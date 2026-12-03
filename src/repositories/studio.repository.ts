import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import type {
  CreateStudioInspirationInput, CreateStudioMoodInput, CreateStudioServiceInput,
  StudioInspiration, StudioMood, StudioService, UpdateStudioInspirationInput,
  UpdateStudioMoodInput, UpdateStudioServiceInput,
} from '../types/studio.types.js';

const serviceFields = `id, name, slug, description, tagline, starting_price, duration_minutes,
  estimated_photo_count, included_photo_count, cover_image_url, cover_image_public_id, metadata, is_active,
  sort_order, created_at, updated_at`;
const moodFields = 'id, name, slug, description, image_url, additional_price, is_active, created_at, updated_at';
const inspirationFields = `id, title, description, image_url, image_public_id, kind, price,
  is_active, sort_order, created_at, updated_at`;

function date(value: unknown): string { return new Date(value as string | Date).toISOString(); }
function service(row: Record<string, unknown>): StudioService {
  return {
    id: row['id'] as string, name: row['name'] as string, slug: row['slug'] as string,
    description: (row['description'] as string | null) ?? null,
    tagline: (row['tagline'] as string | null) ?? null,
    startingPrice: row['starting_price'] === null ? null : Number(row['starting_price']),
    durationMinutes: row['duration_minutes'] === null ? null : Number(row['duration_minutes']),
    estimatedPhotoCount: row['estimated_photo_count'] === null ? null : Number(row['estimated_photo_count']),
    includedPhotoCount: Number(row['included_photo_count'] ?? 0),
    coverImageUrl: (row['cover_image_url'] as string | null) ?? null,
    coverImagePublicId: (row['cover_image_public_id'] as string | null) ?? null,
    metadata: (row['metadata'] as Record<string, unknown>) ?? {}, isActive: row['is_active'] as boolean,
    moods: ((row['moods'] as Record<string, unknown>[] | null) ?? []).map((item) => ({
      id: item['id'] as string, name: item['name'] as string, slug: item['slug'] as string,
      imageUrl: (item['imageUrl'] as string | null) ?? null,
      additionalPrice: item['additionalPrice'] === null ? null : Number(item['additionalPrice']),
    })),
    inspirations: ((row['inspirations'] as Record<string, unknown>[] | null) ?? []).map((item) => ({
      id: item['id'] as string,
      title: item['title'] as string,
      description: (item['description'] as string | null) ?? null,
      imageUrl: item['imageUrl'] as string,
      imagePublicId: item['imagePublicId'] as string,
      kind: item['kind'] as StudioService['inspirations'][number]['kind'],
      price: item['price'] === null ? null : Number(item['price']),
      isActive: item['isActive'] as boolean,
      sortOrder: Number(item['sortOrder']),
    })),
    sortOrder: Number(row['sort_order']), createdAt: date(row['created_at']), updatedAt: date(row['updated_at']),
  };
}
function mood(row: Record<string, unknown>): StudioMood {
  return {
    id: row['id'] as string, name: row['name'] as string, slug: row['slug'] as string,
    description: (row['description'] as string | null) ?? null,
    imageUrl: (row['image_url'] as string | null) ?? null,
    additionalPrice: row['additional_price'] === null ? null : Number(row['additional_price']),
    isActive: row['is_active'] as boolean,
    createdAt: date(row['created_at']), updatedAt: date(row['updated_at']),
  };
}
function inspiration(row: Record<string, unknown>): StudioInspiration {
  return {
    id: row['id'] as string, title: row['title'] as string,
    description: (row['description'] as string | null) ?? null,
    imageUrl: row['image_url'] as string, imagePublicId: row['image_public_id'] as string,
    kind: row['kind'] as StudioInspiration['kind'],
    price: row['price'] === null ? null : Number(row['price']), isActive: row['is_active'] as boolean,
    sortOrder: Number(row['sort_order']),
    services: (row['services'] as StudioInspiration['services'] | null) ?? [],
    moods: ((row['moods'] as Record<string, unknown>[] | null) ?? []).map(mood),
    createdAt: date(row['created_at']), updatedAt: date(row['updated_at']),
  };
}
const inspirationSelect = `SELECT i.${inspirationFields.split(', ').join(', i.')},
  COALESCE((SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'slug', s.slug) ORDER BY s.name)
    FROM studio_service_inspirations si JOIN studio_services s ON s.id = si.service_id
    WHERE si.inspiration_id = i.id), '[]'::json) AS services,
  COALESCE((SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'slug', m.slug,
    'description', m.description, 'image_url', m.image_url, 'additional_price', m.additional_price,
    'is_active', m.is_active, 'created_at', m.created_at, 'updated_at', m.updated_at) ORDER BY m.name)
    FROM studio_inspiration_moods im JOIN studio_moods m ON m.id = im.mood_id
    WHERE im.inspiration_id = i.id AND m.is_active = true), '[]'::json) AS moods
  FROM studio_inspirations i`;

const serviceSelect = `SELECT s.${serviceFields.split(', ').join(', s.')},
  COALESCE((SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'slug', m.slug,
    'imageUrl', m.image_url, 'additionalPrice', sm.additional_price) ORDER BY m.name)
    FROM studio_service_moods sm JOIN studio_moods m ON m.id = sm.mood_id
    WHERE sm.service_id = s.id), '[]'::json) AS moods,
  COALESCE((SELECT json_agg(json_build_object('id', i.id, 'title', i.title,
    'description', i.description, 'imageUrl', i.image_url, 'imagePublicId', i.image_public_id,
    'kind', i.kind, 'price', i.price, 'isActive', i.is_active, 'sortOrder', i.sort_order)
    ORDER BY si.sort_order, i.sort_order, i.title)
    FROM studio_service_inspirations si JOIN studio_inspirations i ON i.id = si.inspiration_id
    WHERE si.service_id = s.id AND i.is_active = true), '[]'::json) AS inspirations
  FROM studio_services s`;

export async function listServices(activeOnly = false): Promise<StudioService[]> {
  const result = await pool.query(`${serviceSelect} ${activeOnly ? 'WHERE s.is_active = true' : ''} ORDER BY s.sort_order, s.name`);
  return (result.rows as Record<string, unknown>[]).map(service);
}
export async function findServiceBySlug(slug: string, activeOnly = true): Promise<StudioService | null> {
  const result = await pool.query(`${serviceSelect} WHERE s.slug = $1 ${activeOnly ? 'AND s.is_active = true' : ''}`, [slug]);
  return result.rows[0] ? service(result.rows[0] as Record<string, unknown>) : null;
}
export async function findServiceById(id: string): Promise<StudioService | null> {
  const result = await pool.query(`${serviceSelect} WHERE s.id = $1`, [id]);
  return result.rows[0] ? service(result.rows[0] as Record<string, unknown>) : null;
}
export async function createService(input: CreateStudioServiceInput): Promise<StudioService> {
  return withClient(async (client) => {
    const result = await client.query(
      `INSERT INTO studio_services (name, slug, description, tagline, starting_price, duration_minutes,
        estimated_photo_count, included_photo_count, cover_image_url, cover_image_public_id, metadata, is_active, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${serviceFields}`,
      [input.name, input.slug, input.description ?? null, input.tagline ?? null, input.startingPrice ?? null,
        input.durationMinutes ?? null, input.estimatedPhotoCount ?? null, input.includedPhotoCount ?? 0,
        input.coverImageUrl ?? null, input.coverImagePublicId ?? null, JSON.stringify(input.metadata ?? {}),
        input.isActive ?? true, input.sortOrder ?? 0],
    );
    const id = (result.rows[0] as { id: string }).id;
    if (input.moods !== undefined) await replaceServiceMoods(client, id, input.moods);
    const saved = await getService(client, id);
    if (!saved) throw new Error('Created service was not found');
    return saved;
  });
}
export async function updateService(id: string, input: UpdateStudioServiceInput): Promise<StudioService | null> {
  const columns: Record<string, string> = { name: 'name', slug: 'slug', description: 'description', tagline: 'tagline', startingPrice: 'starting_price', durationMinutes: 'duration_minutes', estimatedPhotoCount: 'estimated_photo_count', includedPhotoCount: 'included_photo_count', coverImageUrl: 'cover_image_url', coverImagePublicId: 'cover_image_public_id', metadata: 'metadata', isActive: 'is_active', sortOrder: 'sort_order' };
  return withClient(async (client) => {
    const values: unknown[] = []; const updates: string[] = [];
    for (const [key, column] of Object.entries(columns)) {
      const value = input[key as keyof UpdateStudioServiceInput];
      if (value !== undefined) { values.push(key === 'metadata' ? JSON.stringify(value) : value); updates.push(`${column} = $${values.length}${key === 'metadata' ? '::jsonb' : ''}`); }
    }
    if (updates.length) {
      values.push(id);
      const result = await client.query(`UPDATE studio_services SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING id`, values);
      if (!result.rows.length) return null;
    } else if (!(await getService(client, id))) return null;
    if (input.moods !== undefined) await replaceServiceMoods(client, id, input.moods);
    return getService(client, id);
  });
}

async function getService(clientOrPool: PoolClient | typeof pool, id: string): Promise<StudioService | null> {
  const result = await clientOrPool.query(`${serviceSelect} WHERE s.id = $1`, [id]);
  return result.rows[0] ? service(result.rows[0] as Record<string, unknown>) : null;
}

async function replaceServiceMoods(client: PoolClient, serviceId: string, moods: CreateStudioServiceInput['moods']): Promise<void> {
  await client.query('DELETE FROM studio_service_moods WHERE service_id = $1', [serviceId]);
  if (!moods?.length) return;
  const values: unknown[] = [];
  const rows = moods.map((item, index) => {
    values.push(serviceId, item.id, item.additionalPrice);
    const offset = index * 3;
    return `($${offset + 1}, $${offset + 2}, $${offset + 3})`;
  });
  await client.query(`INSERT INTO studio_service_moods (service_id, mood_id, additional_price) VALUES ${rows.join(', ')}`, values);
}

export async function listMoods(activeOnly = false): Promise<StudioMood[]> {
  const result = await pool.query(`SELECT ${moodFields} FROM studio_moods ${activeOnly ? 'WHERE is_active = true' : ''} ORDER BY name`);
  return (result.rows as Record<string, unknown>[]).map(mood);
}
export async function createMood(input: CreateStudioMoodInput): Promise<StudioMood> {
  const result = await pool.query(`INSERT INTO studio_moods (name, slug, description, image_url, additional_price, is_active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${moodFields}`,
    [input.name, input.slug, input.description ?? null, input.imageUrl ?? null, input.additionalPrice ?? null, input.isActive ?? true]);
  return mood(result.rows[0] as Record<string, unknown>);
}
export async function updateMood(id: string, input: UpdateStudioMoodInput): Promise<StudioMood | null> {
  const columns: Record<string, string> = { name: 'name', slug: 'slug', description: 'description', imageUrl: 'image_url', additionalPrice: 'additional_price', isActive: 'is_active' };
  const values: unknown[] = []; const updates: string[] = [];
  for (const [key, column] of Object.entries(columns)) { const value = input[key as keyof UpdateStudioMoodInput]; if (value !== undefined) { values.push(value); updates.push(`${column} = $${values.length}`); } }
  if (!updates.length) return null;
  values.push(id);
  const result = await pool.query(`UPDATE studio_moods SET ${updates.join(', ')} WHERE id = $${values.length} RETURNING ${moodFields}`, values);
  return result.rows[0] ? mood(result.rows[0] as Record<string, unknown>) : null;
}

async function replaceLinks(client: PoolClient, table: 'studio_service_inspirations' | 'studio_inspiration_moods', ownerColumn: 'inspiration_id', ownerId: string, relatedColumn: 'service_id' | 'mood_id', ids: string[]): Promise<void> {
  await client.query(`DELETE FROM ${table} WHERE ${ownerColumn} = $1`, [ownerId]);
  if (ids.length) {
    const values: unknown[] = [];
    const rows = ids.map((id, index) => { values.push(ownerId, id); return `($${index * 2 + 1}, $${index * 2 + 2})`; });
    await client.query(`INSERT INTO ${table} (${ownerColumn}, ${relatedColumn}) VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`, values);
  }
}
async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const value = await fn(client); await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function getInspiration(clientOrPool: PoolClient | typeof pool, id: string): Promise<StudioInspiration | null> {
  const result = await clientOrPool.query(`${inspirationSelect} WHERE i.id = $1`, [id]);
  return result.rows[0] ? inspiration(result.rows[0] as Record<string, unknown>) : null;
}
export async function listInspirations(activeOnly = false, serviceSlug?: string): Promise<StudioInspiration[]> {
  const clauses: string[] = []; const values: unknown[] = [];
  if (activeOnly) clauses.push('i.is_active = true');
  if (serviceSlug !== undefined) { values.push(serviceSlug); clauses.push(`EXISTS (SELECT 1 FROM studio_service_inspirations si JOIN studio_services s ON s.id=si.service_id WHERE si.inspiration_id=i.id AND s.slug=$${values.length} AND s.is_active=true)`); }
  const result = await pool.query(`${inspirationSelect} ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY i.sort_order, i.created_at DESC`, values);
  return (result.rows as Record<string, unknown>[]).map(inspiration);
}
export async function createInspiration(input: CreateStudioInspirationInput): Promise<StudioInspiration> {
  return withClient(async (client) => {
    const result = await client.query(`INSERT INTO studio_inspirations (title, description, image_url, image_public_id, kind, price, is_active, sort_order)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [input.title, input.description ?? null, input.imageUrl, input.imagePublicId, input.kind ?? 'photo_inspiration', input.price ?? null, input.isActive ?? true, input.sortOrder ?? 0]);
    const id = (result.rows[0] as { id: string }).id;
    await replaceLinks(client, 'studio_service_inspirations', 'inspiration_id', id, 'service_id', [...new Set(input.serviceIds)]);
    await replaceLinks(client, 'studio_inspiration_moods', 'inspiration_id', id, 'mood_id', [...new Set(input.moodIds ?? [])]);
    const saved = await getInspiration(client, id);
    if (!saved) throw new Error('Created inspiration was not found');
    return saved;
  });
}
export async function updateInspiration(id: string, input: UpdateStudioInspirationInput): Promise<StudioInspiration | null> {
  return withClient(async (client) => {
    const columns: Record<string, string> = { title: 'title', description: 'description', imageUrl: 'image_url', imagePublicId: 'image_public_id', kind: 'kind', price: 'price', isActive: 'is_active', sortOrder: 'sort_order' };
    const values: unknown[] = []; const updates: string[] = [];
    for (const [key, column] of Object.entries(columns)) { const value = input[key as keyof UpdateStudioInspirationInput]; if (value !== undefined) { values.push(value); updates.push(`${column} = $${values.length}`); } }
    if (updates.length) { values.push(id); const result = await client.query(`UPDATE studio_inspirations SET ${updates.join(', ')} WHERE id=$${values.length} RETURNING id`, values); if (!result.rows.length) return null; }
    else if (!(await getInspiration(client, id))) return null;
    if (input.serviceIds !== undefined) await replaceLinks(client, 'studio_service_inspirations', 'inspiration_id', id, 'service_id', [...new Set(input.serviceIds)]);
    if (input.moodIds !== undefined) await replaceLinks(client, 'studio_inspiration_moods', 'inspiration_id', id, 'mood_id', [...new Set(input.moodIds)]);
    return getInspiration(client, id);
  });
}
