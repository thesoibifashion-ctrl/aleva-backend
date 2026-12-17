import {
  deactivateSharedService, deleteSharedServiceAddon, findSharedServiceById, findSharedServiceBySlug,
  insertSharedService, insertSharedServiceAddon, listSharedServiceAddons, listSharedServices,
  updateSharedService, updateSharedServiceAddon,
} from '../repositories/shared-service.repository.js';
import type {
  SharedServiceAddonInput, SharedServiceInput, SharedServiceType,
  UpdateSharedServiceAddonInput, UpdateSharedServiceInput,
} from '../types/shared-service.types.js';
import { AppError } from '../utils/AppError.js';

function slugFromName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function handleDatabaseError(error: unknown, field = 'name'): never {
  const databaseError = error as { code?: string; column?: string } | null;
  const code = databaseError?.code;
  const column = databaseError?.column;
  if (code === '23505') throw AppError.conflict('A service with this type and slug already exists');
  if (code === '22001') throw AppError.badRequest(`${column === 'description' ? 'description' : field}: Value exceeds the maximum supported length`);
  if (code === '22003') throw AppError.badRequest(`${column === 'price' ? 'price' : 'startingPrice'}: Value exceeds the maximum supported amount`);
  if (code === '22P02') throw AppError.badRequest('Resource ID must be a UUID');
  if (code === '23503') throw AppError.badRequest('The selected service or add-on does not belong to this service type');
  if (code === '23514') throw AppError.badRequest('Service data does not satisfy the service type requirements');
  throw error;
}
function assertServicePrice(type: SharedServiceType, input: Partial<SharedServiceInput>, requireRentalQuantity = false): void {
  if (type === 'rentals' && requireRentalQuantity && (input.availableQuantity === null || input.availableQuantity === undefined)) {
    throw AppError.badRequest('availableQuantity is required for rental services');
  }
  if (type !== 'rentals' && input.availableQuantity !== undefined) {
    throw AppError.badRequest('availableQuantity is only valid for rental services');
  }
}
export const getPublicSharedServices = (type: SharedServiceType) => listSharedServices(type, true);
export async function getPublicSharedService(type: SharedServiceType, slug: string) {
  const service = await findSharedServiceBySlug(type, slug);
  if (!service) throw AppError.notFound('Service not found');
  return service;
}
export const getManagedSharedServices = (type: SharedServiceType) => listSharedServices(type);
export async function getManagedSharedService(type: SharedServiceType, id: string) {
  try {
    const service = await findSharedServiceById(type, id);
    if (!service) throw AppError.notFound('Service not found');
    return service;
  } catch (error) { return handleDatabaseError(error); }
}
export async function createManagedSharedService(type: SharedServiceType, input: SharedServiceInput) {
  assertServicePrice(type, input, true);
  const slug = slugFromName(input.name);
  if (!slug) throw AppError.badRequest('name must contain at least one letter or number');
  try { return await insertSharedService(type, input, slug); } catch (error) { return handleDatabaseError(error); }
}
export async function updateManagedSharedService(type: SharedServiceType, id: string, input: UpdateSharedServiceInput) {
  assertServicePrice(type, input);
  const slug = input.name === undefined ? undefined : slugFromName(input.name);
  if (slug !== undefined && !slug) throw AppError.badRequest('name must contain at least one letter or number');
  try {
    const service = await updateSharedService(type, id, input, slug);
    if (!service) throw AppError.notFound('Service not found');
    return service;
  } catch (error) { return handleDatabaseError(error); }
}
export async function deactivateManagedSharedService(type: SharedServiceType, id: string) {
  try {
    if (!await deactivateSharedService(type, id)) throw AppError.notFound('Service not found');
  } catch (error) { return handleDatabaseError(error); }
}
export async function getManagedSharedServiceAddons(type: SharedServiceType, serviceId: string) {
  try {
    if (!await findSharedServiceById(type, serviceId)) throw AppError.notFound('Service not found');
    return await listSharedServiceAddons(type, serviceId);
  } catch (error) { return handleDatabaseError(error); }
}
export async function createManagedSharedServiceAddon(type: SharedServiceType, serviceId: string, input: SharedServiceAddonInput) {
  try {
    const addon = await insertSharedServiceAddon(type, serviceId, input);
    if (!addon) throw AppError.notFound('Service not found');
    return addon;
  } catch (error) { return handleDatabaseError(error, 'name'); }
}
export async function updateManagedSharedServiceAddon(type: SharedServiceType, serviceId: string, id: string, input: UpdateSharedServiceAddonInput) {
  try {
    const addon = await updateSharedServiceAddon(type, serviceId, id, input);
    if (!addon) throw AppError.notFound('Service add-on not found');
    return addon;
  } catch (error) { return handleDatabaseError(error, input.description !== undefined ? 'description' : input.price !== undefined ? 'price' : 'name'); }
}
export async function deleteManagedSharedServiceAddon(type: SharedServiceType, serviceId: string, id: string) {
  try {
    if (!await deleteSharedServiceAddon(type, serviceId, id)) throw AppError.notFound('Service add-on not found');
  } catch (error) { return handleDatabaseError(error); }
}
