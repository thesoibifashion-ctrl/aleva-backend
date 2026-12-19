import { z } from 'zod';
export const allocateSchema=z.object({assignments:z.array(z.object({photoId:z.string().uuid(),staffId:z.string().uuid()})).min(1).max(300)}).refine(v=>new Set(v.assignments.map(x=>x.photoId)).size===v.assignments.length,'A photo may only appear once per allocation');
export const assignmentStatusSchema=z.object({status:z.enum(['in_progress','completed']),editedPhoto:z.object({imageUrl:z.string().url(),imagePublicId:z.string().min(1).max(255)}).optional()}).refine(v=>v.status!=='completed'||!!v.editedPhoto,'Completion requires editedPhoto');
