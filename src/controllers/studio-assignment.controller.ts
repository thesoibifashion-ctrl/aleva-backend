import type { NextFunction, Response } from 'express';
import type { MaybeAuthenticatedRequest } from '../types/api.types.js';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/response.js';
import * as repo from '../repositories/studio-assignment.repository.js';
import { allocateSchema, assignmentStatusSchema } from '../validators/studio-assignment.validator.js';
function actor(req:MaybeAuthenticatedRequest){if(!req.user)throw AppError.unauthorized('Authentication required');return req.user;}
export async function listEligible(_req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Eligible staff retrieved',await repo.staffList())}catch(e){next(e)}}
export async function listSelected(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Selected photos retrieved',await repo.selectedPhotos(req.params['galleryId'] as string))}catch(e){next(e)}}
export async function listUnassigned(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Unassigned selected photos retrieved',await repo.selectedPhotos(req.params['galleryId'] as string,true))}catch(e){next(e)}}
export async function allocate(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{const parsed=allocateSchema.safeParse(req.body);if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'Invalid allocation');sendSuccess(res,'Photos assigned',await repo.assign(actor(req).id,parsed.data.assignments),201)}catch(e){next(e)}}
export async function reallocate(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{const parsed=allocateSchema.safeParse(req.body);if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'Invalid allocation');sendSuccess(res,'Photos reassigned',await repo.assign(actor(req).id,parsed.data.assignments,true))}catch(e){next(e)}}
export async function bookingOverview(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Photography assignment overview retrieved',await repo.overview(req.params['bookingId'] as string))}catch(e){next(e)}}
export async function myAssignments(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{sendSuccess(res,'Your assignments retrieved',await repo.mine(actor(req).id))}catch(e){next(e)}}
export async function setAssignmentStatus(req:MaybeAuthenticatedRequest,res:Response,next:NextFunction){try{const parsed=assignmentStatusSchema.safeParse(req.body);if(!parsed.success)throw AppError.badRequest(parsed.error.issues[0]?.message??'Invalid assignment update');sendSuccess(res,'Assignment updated',await repo.update(req.params['assignmentId'] as string,actor(req).id,actor(req).role as 'staff'|'admin'|'super_admin',parsed.data.status,parsed.data.editedPhoto))}catch(e){next(e)}}
