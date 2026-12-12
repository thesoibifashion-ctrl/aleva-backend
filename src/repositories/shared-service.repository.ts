import { pool } from '../database/pool.js';
import type {
  SharedService, SharedServiceAddon, SharedServiceAddonInput, SharedServiceInput, SharedServiceType,
  UpdateSharedServiceAddonInput, UpdateSharedServiceInput,
} from '../types/shared-service.types.js';

const selectedService = `s.id, s.service_type, s.name, s.slug, s.description, s.starting_price, s.available_quantity,
  s.duration_minutes, s.images, s.is_active, s.sort_order, s.created_at, s.updated_at,
  COALESCE((SELECT json_agg(json_build_object(
    'id', a.id, 'serviceId', a.service_id, 'serviceType', a.service_type, 'name', a.name,
    'description', a.description, 'price', a.price, 'isActive', a.is_active,
    'sortOrder', a.sort_order, 'createdAt', a.created_at, 'updatedAt', a.updated_at
  ) ORDER BY a.sort_order, a.name) FROM shared_service_addons a
    WHERE a.service_id = s.id AND a.service_type = s.service_type AND a.is_active = true), '[]'::json) AS addons`;

function pricingUnit(type: SharedServiceType): SharedService['pricingUnit'] {
  return type === 'makeup' ? 'person' : type === 'videography' ? 'hour' : 'rental_hour';
}
function mapAddon(row: Record<string, unknown>): SharedServiceAddon {
  return {
    id: row['id'] as string, serviceId: row['serviceId'] as string,
    serviceType: row['serviceType'] as SharedServiceType, name: row['name'] as string,
    description: (row['description'] as string | null) ?? null, price: Number(row['price']),
    isActive: row['isActive'] as boolean, sortOrder: Number(row['sortOrder']),
    createdAt: new Date(row['createdAt'] as string | Date).toISOString(),
    updatedAt: new Date(row['updatedAt'] as string | Date).toISOString(),
  };
}
function mapService(row: Record<string, unknown>): SharedService {
  const type = row['service_type'] as SharedServiceType;
  const addons = (row['addons'] as Record<string, unknown>[] | null) ?? [];
  return {
    id: row['id'] as string, type, name: row['name'] as string, slug: row['slug'] as string,
    description: (row['description'] as string | null) ?? null,
    images: Array.isArray(row['images']) ? row['images'] as string[] : [],
    durationMinutes: row['duration_minutes'] == null ? null : Number(row['duration_minutes']),
    startingPrice: row['starting_price'] == null ? null : Number(row['starting_price']),
    availableQuantity: row['available_quantity'] == null ? null : Number(row['available_quantity']),
    pricingUnit: pricingUnit(type), isActive: row['is_active'] as boolean,
    sortOrder: Number(row['sort_order']), addons: addons.map(mapAddon),
    createdAt: new Date(row['created_at'] as string | Date).toISOString(),
    updatedAt: new Date(row['updated_at'] as string | Date).toISOString(),
  };
}

export async function listSharedServices(type: SharedServiceType, activeOnly = false): Promise<SharedService[]> {
  const result = await pool.query(`SELECT ${selectedService} FROM shared_services s
    WHERE s.service_type = $1 ${activeOnly ? 'AND s.is_active = true' : ''}
    ORDER BY s.sort_order, s.name`, [type]);
  return (result.rows as Record<string, unknown>[]).map(mapService);
}
export async function findSharedServiceById(type: SharedServiceType, id: string, activeOnly = false): Promise<SharedService | null> {
  const result = await pool.query(`SELECT ${selectedService} FROM shared_services s
    WHERE s.service_type = $1 AND s.id = $2 ${activeOnly ? 'AND s.is_active = true' : ''}`, [type, id]);
  return result.rows[0] ? mapService(result.rows[0] as Record<string, unknown>) : null;
}
export async function findSharedServiceBySlug(type: SharedServiceType, slug: string): Promise<SharedService | null> {
  const result = await pool.query(`SELECT ${selectedService} FROM shared_services s
    WHERE s.service_type = $1 AND s.slug = $2 AND s.is_active = true`, [type, slug]);
  return result.rows[0] ? mapService(result.rows[0] as Record<string, unknown>) : null;
}
export async function insertSharedService(type: SharedServiceType, input: SharedServiceInput, slug: string): Promise<SharedService> {
  const result = await pool.query(`INSERT INTO shared_services
    (service_type, name, slug, description, starting_price, duration_minutes, images, is_active, sort_order, available_quantity)
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10) RETURNING id`, [
    type, input.name, slug, input.description ?? null, input.startingPrice ?? null,
    input.durationMinutes ?? null, JSON.stringify(input.images ?? []), input.isActive ?? true, input.sortOrder ?? 0,
    type === 'rentals' ? input.availableQuantity ?? null : null,
  ]);
  return (await findSharedServiceById(type, (result.rows[0] as { id: string }).id))!;
}
export async function updateSharedService(type: SharedServiceType, id: string, input: UpdateSharedServiceInput, slug?: string): Promise<SharedService | null> {
  const columns: Record<string, string> = {
    name: 'name', description: 'description', startingPrice: 'starting_price',
    durationMinutes: 'duration_minutes', images: 'images', isActive: 'is_active', sortOrder: 'sort_order',
    availableQuantity: 'available_quantity',
  };
  const values: unknown[] = []; const updates: string[] = [];
  for (const [key, column] of Object.entries(columns)) {
    const value = input[key as keyof UpdateSharedServiceInput];
    if (value !== undefined) {
      values.push(key === 'images' ? JSON.stringify(value) : value);
      updates.push(`${column} = $${values.length}${key === 'images' ? '::jsonb' : ''}`);
    }
  }
  if (slug !== undefined) { values.push(slug); updates.push(`slug = $${values.length}`); }
  if (!updates.length) return findSharedServiceById(type, id);
  values.push(type, id);
  const result = await pool.query(`UPDATE shared_services SET ${updates.join(', ')}
    WHERE service_type = $${values.length - 1} AND id = $${values.length} RETURNING id`, values);
  return result.rows[0] ? findSharedServiceById(type, id) : null;
}
export async function deactivateSharedService(type: SharedServiceType, id: string): Promise<boolean> {
  const result = await pool.query('UPDATE shared_services SET is_active = false WHERE service_type = $1 AND id = $2 RETURNING id', [type, id]);
  return result.rows.length > 0;
}
export async function insertSharedServiceAddon(type: SharedServiceType, serviceId: string, input: SharedServiceAddonInput): Promise<SharedServiceAddon | null> {
  const result = await pool.query(`INSERT INTO shared_service_addons
      (service_id, service_type, name, description, price, is_active, sort_order)
    SELECT id, service_type, $3, $4, $5, $6, $7 FROM shared_services
    WHERE id = $1 AND service_type = $2
    RETURNING id, service_id AS "serviceId", service_type AS "serviceType", name, description, price,
      is_active AS "isActive", sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt"`, [
    serviceId, type, input.name, input.description ?? null, input.price, input.isActive ?? true, input.sortOrder ?? 0,
  ]);
  return result.rows[0] ? mapAddon(result.rows[0] as Record<string, unknown>) : null;
}
export async function listSharedServiceAddons(type: SharedServiceType, serviceId: string, activeOnly = false): Promise<SharedServiceAddon[]> {
  const result = await pool.query(`SELECT id, service_id AS "serviceId", service_type AS "serviceType", name, description, price,
      is_active AS "isActive", sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt"
    FROM shared_service_addons WHERE service_type = $1 AND service_id = $2
      ${activeOnly ? 'AND is_active = true' : ''} ORDER BY sort_order, name`, [type, serviceId]);
  return (result.rows as Record<string, unknown>[]).map(mapAddon);
}
export async function updateSharedServiceAddon(type: SharedServiceType, serviceId: string, id: string, input: UpdateSharedServiceAddonInput): Promise<SharedServiceAddon | null> {
  const columns: Record<string, string> = { name: 'name', description: 'description', price: 'price', isActive: 'is_active', sortOrder: 'sort_order' };
  const values: unknown[] = []; const updates: string[] = [];
  for (const [key, column] of Object.entries(columns)) {
    const value = input[key as keyof UpdateSharedServiceAddonInput];
    if (value !== undefined) { values.push(value); updates.push(`${column} = $${values.length}`); }
  }
  if (!updates.length) return null;
  values.push(type, serviceId, id);
  const result = await pool.query(`UPDATE shared_service_addons SET ${updates.join(', ')}
    WHERE service_type = $${values.length - 2} AND service_id = $${values.length - 1} AND id = $${values.length}
    RETURNING id, service_id AS "serviceId", service_type AS "serviceType", name, description, price,
      is_active AS "isActive", sort_order AS "sortOrder", created_at AS "createdAt", updated_at AS "updatedAt"`, values);
  return result.rows[0] ? mapAddon(result.rows[0] as Record<string, unknown>) : null;
}
export async function deleteSharedServiceAddon(type: SharedServiceType, serviceId: string, id: string): Promise<boolean> {
  const result = await pool.query('DELETE FROM shared_service_addons WHERE service_type = $1 AND service_id = $2 AND id = $3 RETURNING id', [type, serviceId, id]);
  return result.rows.length > 0;
}
