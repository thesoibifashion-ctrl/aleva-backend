import {
  createAvailabilityBlock, getPublicAvailability, listAvailabilityBlocks, updateAvailabilityBlock,
} from '../repositories/studio-availability.repository.js';
import { AppError } from '../utils/AppError.js';
import type {
  AvailabilityDateFilter, CreateAvailabilityBlockInput, UpdateAvailabilityBlockInput,
} from '../types/studio-availability.types.js';

function repositoryError(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('This date is already blocked');
  if (code === '22P02') throw AppError.badRequest('Invalid availability date ID');
  throw error;
}

export const getManagedAvailability = (filter: AvailabilityDateFilter) => listAvailabilityBlocks(filter);
export const getPublicStudioAvailability = (filter: AvailabilityDateFilter) => getPublicAvailability(filter);
export async function createManagedAvailabilityBlock(input: CreateAvailabilityBlockInput) {
  try { return await createAvailabilityBlock(input); } catch (error) { return repositoryError(error); }
}
export async function updateManagedAvailabilityBlock(id: string, input: UpdateAvailabilityBlockInput) {
  try {
    const result = await updateAvailabilityBlock(id, input);
    if (!result) throw AppError.notFound('Availability block not found');
    return result;
  } catch (error) { return repositoryError(error); }
}
