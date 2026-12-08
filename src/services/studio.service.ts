import {
  createInspiration, createMood, createService, findServiceById, findServiceBySlug,
  listInspirations, listMoods, listServices, updateInspiration, updateMood, updateService,
} from '../repositories/studio.repository.js';
import { AppError } from '../utils/AppError.js';
import type {
  CreateStudioInspirationInput, CreateStudioMoodInput, CreateStudioServiceInput,
  UpdateStudioInspirationInput, UpdateStudioMoodInput, UpdateStudioServiceInput,
} from '../types/studio.types.js';
import { listPricingAddons, listStudioPricingOptions } from '../repositories/studio-pricing.repository.js';

function databaseConflict(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('A record with this name or slug already exists');
  if (code === '23503') throw AppError.badRequest('One or more selected services or moods do not exist');
  if (code === '23514') throw AppError.badRequest('The selected inspiration kind does not support this price');
  throw error;
}
export async function getPublicStudioServices() {
  return Promise.all((await listServices(true)).map(async (service) => ({ ...service,
    pricingOptions: await listStudioPricingOptions(service.id, true), pricingAddons: await listPricingAddons(service.id, true) })));
}
export async function getManagedStudioServices() {
  return Promise.all((await listServices()).map(async (service) => ({ ...service,
    pricingOptions: await listStudioPricingOptions(service.id, false), pricingAddons: await listPricingAddons(service.id, false) })));
}
export async function getManagedStudioService(id: string) {
  const service = await findServiceById(id);
  if (!service) throw AppError.notFound('Studio service not found');
  return { ...service, pricingOptions: await listStudioPricingOptions(service.id, false),
    pricingAddons: await listPricingAddons(service.id, false) };
}
export async function getPublicStudioService(slug: string) {
  const result = await findServiceBySlug(slug, true);
  if (!result) throw AppError.notFound('Studio service not found');
  return { ...result, pricingOptions: await listStudioPricingOptions(result.id, true), pricingAddons: await listPricingAddons(result.id, true) };
}
export async function getStudioServiceInspirations(slug: string) {
  await getPublicStudioService(slug);
  return listInspirations(true, slug);
}
export const getPublicStudioMoods = () => listMoods(true);
export const getManagedStudioMoods = () => listMoods();
export const getManagedStudioInspirations = () => listInspirations();
export async function createManagedStudioService(input: CreateStudioServiceInput) {
  try { return await createService(input); } catch (error) { return databaseConflict(error); }
}
export async function updateManagedStudioService(id: string, input: UpdateStudioServiceInput) {
  try {
    const result = await updateService(id, input);
    if (!result) throw AppError.notFound('Studio service not found');
    return result;
  } catch (error) { return databaseConflict(error); }
}
export async function createManagedStudioMood(input: CreateStudioMoodInput) {
  try { return await createMood(input); } catch (error) { return databaseConflict(error); }
}
export async function updateManagedStudioMood(id: string, input: UpdateStudioMoodInput) {
  try {
    const result = await updateMood(id, input);
    if (!result) throw AppError.notFound('Studio mood not found');
    return result;
  } catch (error) { return databaseConflict(error); }
}
export async function createManagedStudioInspiration(input: CreateStudioInspirationInput) {
  try { return await createInspiration(input); } catch (error) { return databaseConflict(error); }
}
export async function updateManagedStudioInspiration(id: string, input: UpdateStudioInspirationInput) {
  try {
    const update = input.kind === 'photo_inspiration' && input.price === undefined ? { ...input, price: null } : input;
    const result = await updateInspiration(id, update);
    if (!result) throw AppError.notFound('Studio inspiration not found');
    return result;
  } catch (error) { return databaseConflict(error); }
}
