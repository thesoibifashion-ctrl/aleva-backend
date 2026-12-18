import { pool } from '../database/pool.js';
import { DESIGNATED_SUPER_ADMIN_EMAIL } from '../utils/user-roles.js';

async function provisionDesignatedSuperAdmin(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const matches = await client.query(`SELECT id, email, role FROM profiles
      WHERE lower(btrim(email)) = lower($1) FOR UPDATE`, [DESIGNATED_SUPER_ADMIN_EMAIL]);
    if (matches.rows.length === 0) {
      await client.query('COMMIT');
      console.error(`No profile exists for ${DESIGNATED_SUPER_ADMIN_EMAIL}. Register through POST /api/auth/request-code and POST /api/auth/verify-code, then rerun npm run db:provision-super-admin.`);
      process.exitCode = 2;
      return;
    }
    if (matches.rows.length > 1) {
      throw new Error('Multiple profiles match the designated Super Admin email after normalization; no account was changed.');
    }

    const profile = matches.rows[0] as { id: string; email: string; role: string };
    const others = await client.query(`SELECT count(*)::int AS count FROM profiles
      WHERE role = 'super_admin' AND id <> $1`, [profile.id]);
    const otherSuperAdminCount = Number((others.rows[0] as { count: number }).count);

    if (profile.role === 'super_admin') {
      await client.query('COMMIT');
      console.log(JSON.stringify({ email: DESIGNATED_SUPER_ADMIN_EMAIL, roleBefore: 'super_admin', roleAfter: 'super_admin', changed: false, otherSuperAdminCount }));
      return;
    }

    await client.query("UPDATE profiles SET role = 'super_admin' WHERE id = $1", [profile.id]);
    // Initial provisioning has no pre-existing Super Admin actor. Keep it
    // auditable as a bootstrap event without fabricating an actor identity.
    await client.query(`INSERT INTO profile_role_change_audit
      (target_user_id, previous_role, new_role, changed_by_profile_id, change_source)
      VALUES ($1, $2, 'super_admin', NULL, 'bootstrap')`, [profile.id, profile.role]);
    await client.query('COMMIT');
    console.log(JSON.stringify({ email: DESIGNATED_SUPER_ADMIN_EMAIL, roleBefore: profile.role, roleAfter: 'super_admin', changed: true, otherSuperAdminCount }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

provisionDesignatedSuperAdmin().catch((error: unknown) => {
  console.error('Super Admin provisioning failed:', error);
  process.exitCode = 1;
});
