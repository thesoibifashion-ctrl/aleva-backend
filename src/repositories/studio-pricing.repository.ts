import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import type {
  CreateStudioPricingAddonInput, CreateStudioPricingOptionInput, CreateStudioPricingPackageInput,
  StudioPricingAddon, StudioPricingAddonImage, StudioPricingInclusion, StudioPricingOption, StudioPricingPackage,
  UpdateStudioPricingAddonInput, UpdateStudioPricingOptionInput, UpdateStudioPricingPackageInput,
} from '../types/studio-pricing.types.js';

const optionFields = 'id, service_id, name, slug, description, is_active, sort_order, created_at, updated_at';
const packageFields = 'id, pricing_option_id, name, slug, description, outfit_count, price, included_soft_copy_count, is_active, sort_order, created_at, updated_at';
const addonFields = 'id, service_id, pricing_option_id, package_id, name, description, price, is_active, sort_order, images, created_at, updated_at';
const stamp = (v: unknown) => new Date(v as string | Date).toISOString();
function addonImages(value: unknown): StudioPricingAddonImage[] {
  if (Array.isArray(value)) return value as StudioPricingAddonImage[];
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed as StudioPricingAddonImage[] : [];
    } catch { return []; }
  }
  return [];
}
const mapAddon = (r: Record<string, unknown>): StudioPricingAddon => ({
  id: r['id'] as string, serviceId: r['service_id'] as string,
  pricingOptionId: (r['pricing_option_id'] as string | null) ?? null,
  packageId: (r['package_id'] as string | null) ?? null,
  name: r['name'] as string, description: (r['description'] as string | null) ?? null,
  price: Number(r['price']), isActive: r['is_active'] as boolean, sortOrder: Number(r['sort_order']),
  images: addonImages(r['images']),
});

async function inclusionRows(client: PoolClient | typeof pool, packageId: string): Promise<StudioPricingInclusion[]> {
  const result = await client.query(`SELECT id, name, description, sort_order FROM studio_pricing_package_inclusions WHERE package_id = $1 ORDER BY sort_order, id`, [packageId]);
  return (result.rows as Record<string, unknown>[]).map((r) => ({ id: r['id'] as string, name: r['name'] as string,
    description: (r['description'] as string | null) ?? null, sortOrder: Number(r['sort_order']) }));
}
async function addons(client: PoolClient | typeof pool, where: string, values: unknown[]): Promise<StudioPricingAddon[]> {
  const result = await client.query(`SELECT ${addonFields} FROM studio_pricing_addons WHERE ${where} ORDER BY sort_order, name`, values);
  return (result.rows as Record<string, unknown>[]).map(mapAddon);
}
async function mapPackage(client: PoolClient | typeof pool, row: Record<string, unknown>, activeOnly: boolean): Promise<StudioPricingPackage> {
  const id = row['id'] as string;
  return { id, pricingOptionId: row['pricing_option_id'] as string, name: row['name'] as string,
    slug: (row['slug'] as string | null) ?? null, description: (row['description'] as string | null) ?? null,
    outfitCount: row['outfit_count'] == null ? null : Number(row['outfit_count']), price: Number(row['price']),
    includedSoftCopyCount: Number(row['included_soft_copy_count']), inclusions: await inclusionRows(client, id),
    addons: await addons(client, `package_id = $1 ${activeOnly ? 'AND is_active = true' : ''}`, [id]),
    isActive: row['is_active'] as boolean, sortOrder: Number(row['sort_order']),
    createdAt: stamp(row['created_at']), updatedAt: stamp(row['updated_at']) };
}
async function mapOption(client: PoolClient | typeof pool, row: Record<string, unknown>, activeOnly: boolean): Promise<StudioPricingOption> {
  const id = row['id'] as string;
  const packageRows = await client.query(`SELECT ${packageFields} FROM studio_pricing_packages WHERE pricing_option_id = $1 ${activeOnly ? 'AND is_active = true' : ''} ORDER BY sort_order, name`, [id]);
  const serviceId = row['service_id'] as string;
  return { id, serviceId, name: row['name'] as string, slug: (row['slug'] as string | null) ?? null,
    description: (row['description'] as string | null) ?? null,
    packages: await Promise.all((packageRows.rows as Record<string, unknown>[]).map((r) => mapPackage(client, r, activeOnly))),
    addons: await addons(client, `service_id = $1 AND (pricing_option_id IS NULL OR pricing_option_id = $2) AND package_id IS NULL ${activeOnly ? 'AND is_active = true' : ''}`, [serviceId, id]),
    isActive: row['is_active'] as boolean, sortOrder: Number(row['sort_order']), createdAt: stamp(row['created_at']), updatedAt: stamp(row['updated_at']) };
}
export async function listStudioPricingOptions(serviceId: string, activeOnly = false): Promise<StudioPricingOption[]> {
  const result = await pool.query(`SELECT ${optionFields} FROM studio_pricing_options WHERE service_id = $1 ${activeOnly ? 'AND is_active = true' : ''} ORDER BY sort_order, name`, [serviceId]);
  return Promise.all((result.rows as Record<string, unknown>[]).map((r) => mapOption(pool, r, activeOnly)));
}

/** Load the public pricing tree with a fixed number of queries, keeping add-ons at their configured scope. */
export async function getPublicStudioPricingConfiguration(serviceId: string): Promise<{
  pricingOptions: StudioPricingOption[];
  addons: StudioPricingAddon[];
  /** Kept for compatibility with the existing public response shape. */
  pricingAddons: StudioPricingAddon[];
}> {
  const [optionResult, serviceAddonResult] = await Promise.all([
    pool.query(`SELECT ${optionFields} FROM studio_pricing_options
      WHERE service_id = $1 AND is_active = true ORDER BY sort_order, name`, [serviceId]),
    pool.query(`SELECT ${addonFields} FROM studio_pricing_addons
      WHERE service_id = $1 AND pricing_option_id IS NULL AND package_id IS NULL AND is_active = true
      ORDER BY sort_order, name`, [serviceId]),
  ]);
  const options = optionResult.rows as Record<string, unknown>[];
  const serviceAddons = (serviceAddonResult.rows as Record<string, unknown>[]).map(mapAddon);
  if (!options.length) return { pricingOptions: [], addons: serviceAddons, pricingAddons: serviceAddons };

  const optionIds = options.map((row) => row['id'] as string);
  const [packageResult, optionAddonResult] = await Promise.all([
    pool.query(`SELECT ${packageFields} FROM studio_pricing_packages
      WHERE pricing_option_id = ANY($1::uuid[]) AND is_active = true ORDER BY sort_order, name`, [optionIds]),
    pool.query(`SELECT ${addonFields} FROM studio_pricing_addons
      WHERE service_id = $1 AND pricing_option_id = ANY($2::uuid[]) AND package_id IS NULL AND is_active = true
      ORDER BY sort_order, name`, [serviceId, optionIds]),
  ]);
  const packages = packageResult.rows as Record<string, unknown>[];
  const packageIds = packages.map((row) => row['id'] as string);
  const [inclusionResult, packageAddonResult] = packageIds.length
    ? await Promise.all([
      pool.query(`SELECT id, package_id, name, description, sort_order FROM studio_pricing_package_inclusions
        WHERE package_id = ANY($1::uuid[]) ORDER BY sort_order, id`, [packageIds]),
      pool.query(`SELECT ${addonFields} FROM studio_pricing_addons
        WHERE service_id = $1 AND package_id = ANY($2::uuid[]) AND is_active = true ORDER BY sort_order, name`, [serviceId, packageIds]),
    ])
    : [{ rows: [] as Record<string, unknown>[] }, { rows: [] as Record<string, unknown>[] }];

  const inclusionsByPackage = new Map<string, StudioPricingInclusion[]>();
  for (const row of inclusionResult.rows as Record<string, unknown>[]) {
    const packageId = row['package_id'] as string;
    const values = inclusionsByPackage.get(packageId) ?? [];
    values.push({ id: row['id'] as string, name: row['name'] as string,
      description: (row['description'] as string | null) ?? null, sortOrder: Number(row['sort_order']) });
    inclusionsByPackage.set(packageId, values);
  }
  const packageAddons = new Map<string, StudioPricingAddon[]>();
  for (const row of packageAddonResult.rows as Record<string, unknown>[]) {
    const addon = mapAddon(row); const values = packageAddons.get(addon.packageId!) ?? [];
    values.push(addon); packageAddons.set(addon.packageId!, values);
  }
  const packagesByOption = new Map<string, StudioPricingPackage[]>();
  for (const row of packages) {
    const id = row['id'] as string; const optionId = row['pricing_option_id'] as string;
    const value: StudioPricingPackage = {
      id, pricingOptionId: optionId, name: row['name'] as string,
      slug: (row['slug'] as string | null) ?? null, description: (row['description'] as string | null) ?? null,
      outfitCount: row['outfit_count'] == null ? null : Number(row['outfit_count']), price: Number(row['price']),
      includedSoftCopyCount: Number(row['included_soft_copy_count']), inclusions: inclusionsByPackage.get(id) ?? [],
      addons: packageAddons.get(id) ?? [], isActive: row['is_active'] as boolean, sortOrder: Number(row['sort_order']),
      createdAt: stamp(row['created_at']), updatedAt: stamp(row['updated_at']),
    };
    const values = packagesByOption.get(optionId) ?? []; values.push(value); packagesByOption.set(optionId, values);
  }
  const optionAddons = new Map<string, StudioPricingAddon[]>();
  for (const row of optionAddonResult.rows as Record<string, unknown>[]) {
    const addon = mapAddon(row); const values = optionAddons.get(addon.pricingOptionId!) ?? [];
    values.push(addon); optionAddons.set(addon.pricingOptionId!, values);
  }
  return {
    pricingOptions: options.map((row) => {
      const id = row['id'] as string;
      return { id, serviceId, name: row['name'] as string, slug: (row['slug'] as string | null) ?? null,
        description: (row['description'] as string | null) ?? null, packages: packagesByOption.get(id) ?? [],
        addons: optionAddons.get(id) ?? [], isActive: row['is_active'] as boolean, sortOrder: Number(row['sort_order']),
        createdAt: stamp(row['created_at']), updatedAt: stamp(row['updated_at']) };
    }),
    addons: serviceAddons,
    pricingAddons: serviceAddons,
  };
}
export async function findStudioPricingOption(idOrSlug: string, serviceId?: string, activeOnly = false): Promise<StudioPricingOption | null> {
  const result = await pool.query(`SELECT ${optionFields} FROM studio_pricing_options WHERE (id::text = $1 OR slug = $1)
    ${serviceId ? 'AND service_id = $2' : ''} ${activeOnly ? 'AND is_active = true' : ''} LIMIT 1`, serviceId ? [idOrSlug, serviceId] : [idOrSlug]);
  return result.rows[0] ? mapOption(pool, result.rows[0] as Record<string, unknown>, activeOnly) : null;
}
export async function findStudioPricingPackage(idOrSlug: string, activeOnly = false): Promise<(StudioPricingPackage & { serviceId: string; option: { id: string; name: string; slug: string | null } }) | null> {
  const result = await pool.query(`SELECT p.*, o.service_id, o.id AS option_id, o.name AS option_name, o.slug AS option_slug, o.is_active AS option_active
    FROM studio_pricing_packages p JOIN studio_pricing_options o ON o.id = p.pricing_option_id
    WHERE (p.id::text = $1 OR p.slug = $1) ${activeOnly ? 'AND p.is_active = true AND o.is_active = true' : ''} LIMIT 1`, [idOrSlug]);
  if (!result.rows[0]) return null;
  const row = result.rows[0] as Record<string, unknown>;
  return { ...await mapPackage(pool, row, activeOnly), serviceId: row['service_id'] as string,
    option: { id: row['option_id'] as string, name: row['option_name'] as string, slug: (row['option_slug'] as string | null) ?? null } };
}
export async function findAdminPricingPackage(identifier:string){return findStudioPricingPackage(identifier,false);}
async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect(); try { await client.query('BEGIN'); const r = await fn(client); await client.query('COMMIT'); return r; }
  catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
export async function createPricingOption(serviceId: string, input: CreateStudioPricingOptionInput): Promise<StudioPricingOption> {
  return tx(async (c) => { const r = await c.query(`INSERT INTO studio_pricing_options (service_id,name,slug,description,is_active,sort_order) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${optionFields}`,
    [serviceId,input.name,input.slug ?? null,input.description ?? null,input.isActive ?? true,input.sortOrder ?? 0]); return mapOption(c,r.rows[0] as Record<string,unknown>,false); });
}
const optionColumns: Record<string,string> = { name:'name', slug:'slug', description:'description', isActive:'is_active', sortOrder:'sort_order' };
export async function updatePricingOption(id: string, input: UpdateStudioPricingOptionInput): Promise<StudioPricingOption | null> {
  return tx(async(c) => { const values: unknown[]=[]; const sets:string[]=[]; for(const [k,col] of Object.entries(optionColumns)){const v=input[k as keyof UpdateStudioPricingOptionInput];if(v!==undefined){values.push(v);sets.push(`${col}=$${values.length}`);}}
    if(sets.length){values.push(id);const r=await c.query(`UPDATE studio_pricing_options SET ${sets.join(',')} WHERE id=$${values.length} RETURNING id`,values);if(!r.rows.length)return null;}
    const r=await c.query(`SELECT ${optionFields} FROM studio_pricing_options WHERE id=$1`,[id]);return r.rows[0]?mapOption(c,r.rows[0] as Record<string,unknown>,false):null; });
}
export async function deletePricingOption(id: string): Promise<'deleted'|'history'|'missing'> {
  return tx(async(c)=>{const used=await c.query(`SELECT 1 FROM studio_bookings WHERE pricing_option_id=$1 OR items @> $2::jsonb LIMIT 1`,[id,JSON.stringify([{originalId:id}])]);if(used.rows.length)return 'history';const r=await c.query('DELETE FROM studio_pricing_options WHERE id=$1 RETURNING id',[id]);return r.rows.length?'deleted':'missing';});
}
async function replaceInclusions(c: PoolClient, packageId: string, items: CreateStudioPricingPackageInput['inclusions']): Promise<void> {
  if(items===undefined)return; const retained=items.flatMap(x=>x.id?[x.id]:[]);
  if(retained.length) await c.query('DELETE FROM studio_pricing_package_inclusions WHERE package_id=$1 AND NOT (id=ANY($2::uuid[]))',[packageId,retained]); else await c.query('DELETE FROM studio_pricing_package_inclusions WHERE package_id=$1',[packageId]);
  for(let i=0;i<items.length;i++){const item=items[i]!;if(item.id){const updated=await c.query(`UPDATE studio_pricing_package_inclusions SET name=$3,description=$4,sort_order=$5 WHERE package_id=$1 AND id=$2`,[packageId,item.id,item.name,item.description??null,item.sortOrder??i]);if(!updated.rowCount)throw AppError.badRequest('An inclusion does not belong to this package');}
    else await c.query(`INSERT INTO studio_pricing_package_inclusions(package_id,name,description,sort_order) VALUES($1,$2,$3,$4)`,[packageId,item.name,item.description??null,item.sortOrder??i]);}
}
export async function createPricingPackage(optionId:string,input:CreateStudioPricingPackageInput):Promise<StudioPricingPackage>{return tx(async(c)=>{const r=await c.query(`INSERT INTO studio_pricing_packages(pricing_option_id,name,slug,description,outfit_count,price,included_soft_copy_count,is_active,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${packageFields}`,[optionId,input.name,input.slug??null,input.description??null,input.outfitCount??null,input.price,input.includedSoftCopyCount??0,input.isActive??true,input.sortOrder??0]);const row=r.rows[0] as Record<string,unknown>;await replaceInclusions(c,row['id'] as string,input.inclusions);return mapPackage(c,row,false);});}
const packageColumns:Record<string,string>={name:'name',slug:'slug',description:'description',outfitCount:'outfit_count',price:'price',includedSoftCopyCount:'included_soft_copy_count',isActive:'is_active',sortOrder:'sort_order'};
export async function updatePricingPackage(id:string,input:UpdateStudioPricingPackageInput):Promise<StudioPricingPackage|null>{return tx(async(c)=>{const vals:unknown[]=[];const sets:string[]=[];for(const[k,col]of Object.entries(packageColumns)){const v=input[k as keyof UpdateStudioPricingPackageInput];if(v!==undefined){vals.push(v);sets.push(`${col}=$${vals.length}`);}}if(sets.length){vals.push(id);const u=await c.query(`UPDATE studio_pricing_packages SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING id`,vals);if(!u.rows.length)return null;}const r=await c.query(`SELECT ${packageFields} FROM studio_pricing_packages WHERE id=$1`,[id]);if(!r.rows[0])return null;await replaceInclusions(c,id,input.inclusions);return mapPackage(c,r.rows[0] as Record<string,unknown>,false);});}
export async function deletePricingPackage(id:string):Promise<'deleted'|'history'|'missing'>{return tx(async(c)=>{const used=await c.query(`SELECT 1 FROM studio_bookings WHERE pricing_package_id=$1 OR items @> $2::jsonb LIMIT 1`,[id,JSON.stringify([{originalId:id}])]);if(used.rows.length)return'history';const r=await c.query('DELETE FROM studio_pricing_packages WHERE id=$1 RETURNING id',[id]);return r.rows.length?'deleted':'missing';});}
export async function listPricingAddons(serviceId:string,activeOnly=false):Promise<StudioPricingAddon[]>{return addons(pool,`service_id=$1 ${activeOnly?'AND is_active=true':''}`,[serviceId]);}
export async function createPricingAddon(serviceId:string,input:CreateStudioPricingAddonInput):Promise<StudioPricingAddon>{const r=await pool.query(`INSERT INTO studio_pricing_addons(service_id,pricing_option_id,package_id,name,description,price,is_active,sort_order,images) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) RETURNING ${addonFields}`,[serviceId,input.pricingOptionId??null,input.packageId??null,input.name,input.description??null,input.price,input.isActive??true,input.sortOrder??0,JSON.stringify(input.images??[])]);return mapAddon(r.rows[0] as Record<string,unknown>);}
const addonColumns:Record<string,string>={pricingOptionId:'pricing_option_id',packageId:'package_id',name:'name',description:'description',price:'price',isActive:'is_active',sortOrder:'sort_order',images:'images'};
export async function updatePricingAddon(id:string,input:UpdateStudioPricingAddonInput):Promise<StudioPricingAddon|null>{const vals:unknown[]=[];const sets:string[]=[];for(const[k,col]of Object.entries(addonColumns)){const v=input[k as keyof UpdateStudioPricingAddonInput];if(v!==undefined){vals.push(k==='images'?JSON.stringify(v):v);sets.push(`${col}=$${vals.length}${k==='images'?'::jsonb':''}`);}}if(!sets.length)return null;vals.push(id);const r=await pool.query(`UPDATE studio_pricing_addons SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING ${addonFields}`,vals);return r.rows[0]?mapAddon(r.rows[0] as Record<string,unknown>):null;}
export async function deletePricingAddon(id:string):Promise<'deleted'|'history'|'missing'>{return tx(async(c)=>{const used=await c.query(`SELECT 1 FROM studio_bookings WHERE items @> $1::jsonb LIMIT 1`,[JSON.stringify([{originalId:id}])]);if(used.rows.length)return'history';const r=await c.query('DELETE FROM studio_pricing_addons WHERE id=$1 RETURNING id',[id]);return r.rows.length?'deleted':'missing';});}
