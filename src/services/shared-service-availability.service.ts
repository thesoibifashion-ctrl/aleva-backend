import {
  bulkCreateSharedServiceAvailabilityDates, createSharedServiceAvailabilityDate,
  createSharedServiceAvailabilitySlot, deleteSharedServiceAvailabilityDate,
  deleteSharedServiceAvailabilitySlot, listSharedServiceAvailability,
  updateSharedServiceAvailabilityDate, updateSharedServiceAvailabilitySlot,
} from '../repositories/shared-service-availability.repository.js';
import { findSharedServiceById } from '../repositories/shared-service.repository.js';
import type {
  SharedServiceAvailabilityDateInput, SharedServiceAvailabilityFilter,
  SharedServiceAvailabilitySlotInput, SharedServiceType,
} from '../types/shared-service.types.js';
import { AppError } from '../utils/AppError.js';

function handle(error: unknown): never {
  const code = (error as { code?: string } | null)?.code;
  if (code === '23505') throw AppError.conflict('This service availability date or slot already exists');
  if (code === '23503') throw AppError.conflict('Availability cannot be removed while it is used by a booking');
  if (code === '22P02') throw AppError.badRequest('Resource ID must be a UUID');
  if (code === '22001') throw AppError.badRequest('notes: Must be at most 5000 characters');
  throw error;
}
async function requireService(type: SharedServiceType, serviceId: string): Promise<void> {
  try { if (!await findSharedServiceById(type, serviceId)) throw AppError.notFound('Service not found'); }
  catch (error) { return handle(error); }
}
export async function getPublicServiceAvailability(type: SharedServiceType, serviceId: string, filter: SharedServiceAvailabilityFilter) {
  await requireService(type, serviceId);
  // Closed rows are explicit blackout exceptions; absent dates remain bookable by default.
  try { return await listSharedServiceAvailability(type, serviceId, { ...filter, status: 'all' }); }
  catch (error) { return handle(error); }
}
export async function getAdminServiceAvailability(type: SharedServiceType, serviceId: string, filter: SharedServiceAvailabilityFilter) {
  await requireService(type, serviceId);
  try { return await listSharedServiceAvailability(type, serviceId, filter); }
  catch (error) { return handle(error); }
}
export async function createAdminServiceAvailabilityDate(type: SharedServiceType, serviceId: string, input: SharedServiceAvailabilityDateInput) {
  await requireService(type, serviceId);
  try {
    const result = await createSharedServiceAvailabilityDate(type, serviceId, input);
    if (!result) throw AppError.notFound('Service not found');
    return result;
  } catch (error) { return handle(error); }
}
export async function bulkCreateAdminServiceAvailabilityDates(type: SharedServiceType, serviceId: string, inputs: SharedServiceAvailabilityDateInput[]) {
  await requireService(type, serviceId);
  try {
    const result = await bulkCreateSharedServiceAvailabilityDates(type, serviceId, inputs);
    if (!result) throw AppError.notFound('Service not found');
    return result;
  } catch (error) { return handle(error); }
}
export async function updateAdminServiceAvailabilityDate(type: SharedServiceType, serviceId: string, id: string, input: { isOpen?: boolean; notes?: string | null }) {
  try {
    const date = await updateSharedServiceAvailabilityDate(type, serviceId, id, input);
    if (!date) throw AppError.notFound('Availability date not found for this service');
    return { date };
  } catch (error) { return handle(error); }
}
export async function deleteAdminServiceAvailabilityDate(type: SharedServiceType, serviceId: string, id: string) {
  try {
    if (!await deleteSharedServiceAvailabilityDate(type, serviceId, id)) throw AppError.notFound('Availability date not found for this service');
  } catch (error) { return handle(error); }
}
export async function createAdminServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, dateId: string, input: SharedServiceAvailabilitySlotInput) {
  try {
    if (!await createSharedServiceAvailabilitySlot(type, serviceId, dateId, input)) throw AppError.notFound('Availability date not found for this service');
  } catch (error) { return handle(error); }
}
export async function updateAdminServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, id: string, input: Partial<SharedServiceAvailabilitySlotInput>) {
  try {
    if (!await updateSharedServiceAvailabilitySlot(type, serviceId, id, input)) throw AppError.notFound('Availability slot not found for this service');
  } catch (error) { return handle(error); }
}
export async function deleteAdminServiceAvailabilitySlot(type: SharedServiceType, serviceId: string, id: string) {
  try {
    if (!await deleteSharedServiceAvailabilitySlot(type, serviceId, id)) throw AppError.notFound('Availability slot not found for this service');
  } catch (error) { return handle(error); }
}
