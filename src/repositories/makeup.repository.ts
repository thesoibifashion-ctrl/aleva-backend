import { pool } from '../database/pool.js';
import type { CreateMakeupInput, MakeupService, UpdateMakeupInput } from '../types/makeup.types.js';

const fields = `id, name, slug, description, starting_price, duration_minutes,
  images, is_active, sort_order, created_at, updated_at`;

function map(row: Record<string, unknown>): MakeupService {
  return {
    id: row['id'] as string,
    name: row['name'] as string,
    slug: row['slug'] as string,
    description: (row['description'] as string | null) ?? null,
    startingPrice: row['starting_price'] == null ? null : Number(row['starting_price']),
    durationMinutes: row['duration_minutes'] == null ? null : Number(row['duration_minutes']),
    images: Array.isArray(row['images']) ? row['images'] as string[] : [],
    isActive: row['is_active'] as boolean,
    sortOrder: Number(row['sort_order']),
    createdAt: new Date(row['created_at'] as string | Date).toISOString(),
    updatedAt: new Date(row['updated_at'] as string | Date).toISOString(),
  };
}

export async function listMakeup(activeOnly = false): Promise<MakeupService[]> {
  const result = await pool.query(`SELECT ${fields} FROM shared_services
    WHERE service_type = 'makeup' ${activeOnly ? 'AND is_active = true' : ''} ORDER BY sort_order ASC, name ASC`);
  return (result.rows as Record<string, unknown>[]).map(map);
}

export async function findMakeupById(id: string): Promise<MakeupService | null> {
  const result = await pool.query(`SELECT ${fields} FROM shared_services WHERE id = $1 AND service_type = 'makeup'`, [id]);
  return result.rows[0] ? map(result.rows[0] as Record<string, unknown>) : null;
}

export async function findActiveMakeupBySlug(slug: string): Promise<MakeupService | null> {
  const result = await pool.query(`SELECT ${fields} FROM shared_services WHERE slug = $1 AND service_type = 'makeup' AND is_active = true`, [slug]);
  return result.rows[0] ? map(result.rows[0] as Record<string, unknown>) : null;
}

export async function createMakeup(input: CreateMakeupInput, slug: string): Promise<MakeupService> {
  const result = await pool.query(`INSERT INTO shared_services
    (service_type, name, slug, description, starting_price, duration_minutes, images, is_active, sort_order)
    VALUES ('makeup', $1, $2, $3, $4, $5, $6::jsonb, $7, $8) RETURNING ${fields}`,
  [input.name, slug, input.description ?? null, input.startingPrice ?? null, input.durationMinutes ?? null,
    JSON.stringify(input.images ?? []), input.isActive ?? true, input.sortOrder ?? 0]);
  return map(result.rows[0] as Record<string, unknown>);
}

export async function updateMakeup(id: string, input: UpdateMakeupInput, slug?: string): Promise<MakeupService | null> {
  const columns: Record<string, string> = {
    name: 'name', description: 'description', startingPrice: 'starting_price',
    durationMinutes: 'duration_minutes', images: 'images', isActive: 'is_active', sortOrder: 'sort_order',
  };
  const values: unknown[] = [];
  const updates: string[] = [];
  for (const [key, column] of Object.entries(columns)) {
    const value = input[key as keyof UpdateMakeupInput];
    if (value !== undefined) {
      values.push(key === 'images' ? JSON.stringify(value) : value);
      updates.push(`${column} = $${values.length}${key === 'images' ? '::jsonb' : ''}`);
    }
  }
  if (slug !== undefined) { values.push(slug); updates.push(`slug = $${values.length}`); }
  values.push(id);
  const result = await pool.query(`UPDATE shared_services SET ${updates.join(', ')}
    WHERE id = $${values.length} AND service_type = 'makeup' RETURNING ${fields}`, values);
  return result.rows[0] ? map(result.rows[0] as Record<string, unknown>) : null;
}

export async function deleteMakeup(id: string): Promise<boolean> {
  const result = await pool.query("UPDATE shared_services SET is_active = false WHERE id = $1 AND service_type = 'makeup' RETURNING id", [id]);
  return result.rows.length > 0;
}
