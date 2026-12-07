import { pool } from '../database/pool.js';
import { env } from '../config/env.js';

export interface RefreshTokenRecord {
  id: string;
  familyId: string;
  profileId: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

export async function createRefreshToken(input: { familyId: string; profileId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
  await pool.query(
    `INSERT INTO refresh_tokens (family_id, profile_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [input.familyId, input.profileId, input.tokenHash, input.expiresAt],
  );
}

export async function rotateRefreshToken(input: {
  tokenHash: string;
  replacementHash: string;
  replacementExpiresAt: Date;
  gracePeriodMs?: number;
}): Promise<{ status: 'ok'; profileId: string; familyId: string } | { status: 'invalid' | 'expired' | 'revoked' }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(
      `SELECT id, family_id FROM refresh_tokens WHERE token_hash = $1`, [input.tokenHash],
    );
    const row = found.rows[0] as Record<string, unknown> | undefined;
    if (!row) { await client.query('COMMIT'); return { status: 'invalid' }; }
    const familyId = row['family_id'] as string;
    // Serialize every operation in a family, including logout and rotations of
    // sibling tokens. The advisory lock is transaction scoped.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [familyId]);
    const locked = await client.query(
      `SELECT id, family_id, profile_id, expires_at, revoked_at, revoked_reason, family_revoked_at
       FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE`, [input.tokenHash],
    );
    const current = locked.rows[0] as Record<string, unknown> | undefined;
    if (!current) { await client.query('COMMIT'); return { status: 'invalid' }; }
    Object.assign(row, current);
    const revokedAt = row['revoked_at'] as Date | null;
    const expiresAt = new Date(row['expires_at'] as string | Date);
    const familyRevokedAt = row['family_revoked_at'] as Date | null;
    if (expiresAt.getTime() <= Date.now()) {
      if (!revokedAt) await client.query("UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'expired' WHERE id = $1", [row['id']]);
      await client.query('COMMIT');
      return { status: 'expired' };
    }
    if (revokedAt) {
      const graceMs = input.gracePeriodMs ?? env.refreshTokenRotationGracePeriodSeconds * 1000;
      const rotationGraceAllowed = row['revoked_reason'] === 'rotation'
        && familyRevokedAt === null
        && graceMs > 0
        && Date.now() - revokedAt.getTime() <= graceMs;
      if (!rotationGraceAllowed) {
        // Reuse outside the rotation window is replay detection and revokes all descendants.
        await client.query(`UPDATE refresh_tokens
          SET revoked_at = COALESCE(revoked_at, now()),
              revoked_reason = COALESCE(revoked_reason, 'replay'),
              family_revoked_at = COALESCE(family_revoked_at, now())
          WHERE family_id = $1`, [familyId]);
        await client.query('COMMIT');
        return { status: 'revoked' };
      }

      // A grace retry creates another valid sibling; do not replace or revoke the
      // first replacement, since the browser may receive either Set-Cookie.
      await client.query(
        `INSERT INTO refresh_tokens (family_id, profile_id, token_hash, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [familyId, row['profile_id'], input.replacementHash, input.replacementExpiresAt],
      );
      await client.query('COMMIT');
      return { status: 'ok', profileId: row['profile_id'] as string, familyId };
    }
    const replacement = await client.query(
      `INSERT INTO refresh_tokens (family_id, profile_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [familyId, row['profile_id'], input.replacementHash, input.replacementExpiresAt],
    );
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), revoked_reason = 'rotation', replaced_by = $2 WHERE id = $1`,
      [row['id'], (replacement.rows[0] as Record<string, unknown>)['id']],
    );
    await client.query('COMMIT');
    return { status: 'ok', profileId: row['profile_id'] as string, familyId };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

export async function revokeRefreshToken(tokenHash: string, reason: 'logout' | 'password_change' | 'admin' = 'logout'): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('SELECT family_id FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
    const row = result.rows[0] as Record<string, unknown> | undefined;
    if (row) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [row['family_id']]);
      await client.query(`UPDATE refresh_tokens
      SET revoked_at = COALESCE(revoked_at, now()),
          revoked_reason = COALESCE(revoked_reason, $2),
          family_revoked_at = COALESCE(family_revoked_at, now())
      WHERE family_id = $1`, [row['family_id'], reason]);
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
