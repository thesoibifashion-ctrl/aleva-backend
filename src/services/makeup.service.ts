import {
  createMakeup, deleteMakeup, findActiveMakeupBySlug, findMakeupById, listMakeup, updateMakeup,
} from '../repositories/makeup.repository.js';
import { AppError } from '../utils/AppError.js';
import type { CreateMakeupInput, UpdateMakeupInput } from '../types/makeup.types.js';

function slugFromName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function handleDatabaseError(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('A makeup service with this slug already exists');
  if (code === '22P02') throw AppError.badRequest('Makeup service ID must be a UUID');
  throw error;
}

export const getPublicMakeup = () => listMakeup(true);
export const getManagedMakeup = () => listMakeup(false);

export async function getPublicMakeupBySlug(slug: string) {
  const makeup = await findActiveMakeupBySlug(slug);
  if (!makeup) throw AppError.notFound('Makeup service not found');
  return makeup;
}

export async function getManagedMakeupById(id: string) {
  try {
    const makeup = await findMakeupById(id);
    if (!makeup) throw AppError.notFound('Makeup service not found');
    return makeup;
  } catch (error) { return handleDatabaseError(error); }
}

export async function createManagedMakeup(input: CreateMakeupInput) {
  const slug = slugFromName(input.name);
  if (!slug) throw AppError.badRequest('name must contain at least one letter or number');
  try { return await createMakeup(input, slug); } catch (error) { return handleDatabaseError(error); }
}

export async function updateManagedMakeup(id: string, input: UpdateMakeupInput) {
  const slug = input.name === undefined ? undefined : slugFromName(input.name);
  if (slug !== undefined && !slug) throw AppError.badRequest('name must contain at least one letter or number');
  try {
    const makeup = await updateMakeup(id, input, slug);
    if (!makeup) throw AppError.notFound('Makeup service not found');
    return makeup;
  } catch (error) { return handleDatabaseError(error); }
}

export async function removeManagedMakeup(id: string): Promise<void> {
  try {
    if (!await deleteMakeup(id)) throw AppError.notFound('Makeup service not found');
  } catch (error) { return handleDatabaseError(error); }
}
