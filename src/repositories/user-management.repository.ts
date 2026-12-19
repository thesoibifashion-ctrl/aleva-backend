import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { isDesignatedSuperAdminEmail } from '../utils/user-roles.js';
import type { ManagedUser, ManagedUserList, ManagedUserListQuery } from '../types/user-management.types.js';
import type { AssignableUserRole, UserRole } from '../utils/user-roles.js';

const userFields = `id, full_name, email, phone, avatar_url, role, is_active, created_at, updated_at`;

function mapUser(row: Record<string, unknown>): ManagedUser {
  return {
    id: row['id'] as string,
    name: row['full_name'] as string,
    email: row['email'] as string,
    phone: (row['phone'] as string | null) ?? null,
    avatarUrl: (row['avatar_url'] as string | null) ?? null,
    role: row['role'] as UserRole,
    isActive: row['is_active'] as boolean,
    createdAt: new Date(row['created_at'] as string | Date).toISOString(),
    updatedAt: new Date(row['updated_at'] as string | Date).toISOString(),
  };
}

async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listManagedUsers(query: ManagedUserListQuery): Promise<ManagedUserList> {
  const clauses: string[] = [];
  const values: unknown[] = [];
  if (query.role) {
    values.push(query.role);
    clauses.push(`role = $${values.length}`);
  }
  if (query.q) {
    values.push(`%${query.q}%`);
    clauses.push(`(full_name ILIKE $${values.length} OR email ILIKE $${values.length})`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const countResult = await pool.query(`SELECT count(*)::int AS total FROM profiles ${where}`, values);
  const total = Number((countResult.rows[0] as { total: number }).total);
  const offset = (query.page - 1) * query.pageSize;
  const pageValues = [...values, query.pageSize, offset];
  const result = await pool.query(`SELECT ${userFields} FROM profiles ${where}
    ORDER BY created_at DESC, id ASC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, pageValues);
  return {
    users: (result.rows as Record<string, unknown>[]).map(mapUser),
    pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) },
  };
}

export async function changeManagedUserRole(targetUserId: string, actorId: string, newRole: AssignableUserRole): Promise<ManagedUser | null> {
  return withTransaction(async (client) => {
    const actor = await client.query('SELECT id FROM profiles WHERE id = $1 AND is_active = true FOR SHARE', [actorId]);
    if (!actor.rows[0]) throw AppError.forbidden('Active authenticated account required');

    const targetResult = await client.query(`SELECT ${userFields} FROM profiles WHERE id = $1 FOR UPDATE`, [targetUserId]);
    const target = targetResult.rows[0] as Record<string, unknown> | undefined;
    if (!target) return null;
    if (isDesignatedSuperAdminEmail(target['email'] as string)) {
      throw AppError.conflict('The designated Super Admin role cannot be changed through this endpoint');
    }
    const previousRole = target['role'] as UserRole;
    if (previousRole === 'super_admin') {
      throw AppError.conflict('Existing Super Admin accounts cannot be changed through this endpoint');
    }
    if (previousRole === newRole) return mapUser(target);

    const updated = await client.query(`UPDATE profiles SET role = $2 WHERE id = $1 RETURNING ${userFields}`,
      [targetUserId, newRole]);
    if (!updated.rows[0]) return null;
    await client.query(`INSERT INTO profile_role_change_audit
      (target_user_id, previous_role, new_role, changed_by_profile_id, change_source)
      VALUES ($1, $2, $3, $4, 'authenticated_user')`, [targetUserId, previousRole, newRole, actorId]);
    return mapUser(updated.rows[0] as Record<string, unknown>);
  });
}
