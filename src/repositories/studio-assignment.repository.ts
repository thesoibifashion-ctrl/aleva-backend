import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import type { AssignmentOverview, StudioPhotoAssignment, StudioPhotoAssignmentHistory } from '../types/studio-assignment.types.js';
import { AppError } from '../utils/AppError.js';
import { enqueueEditedPhotosReadyIfComplete } from './studio-gallery.repository.js';

async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect(); try { await c.query('BEGIN'); const v = await fn(c); await c.query('COMMIT'); return v; }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
const select = `SELECT a.id,a.booking_id,a.gallery_id,a.photo_id,p.original_file_name,p.image_url,p.image_public_id,
 a.staff_id,sp.full_name staff_name,sp.email staff_email,a.assigned_by,ap.full_name actor_name,a.status,a.assigned_at,a.completed_at,
 a.edited_image_url,a.edited_image_public_id FROM studio_photo_assignments a
 JOIN studio_gallery_photos p ON p.id=a.photo_id JOIN studio_booking_galleries g ON g.id=a.gallery_id
 JOIN studio_bookings b ON b.id=g.booking_id AND b.is_test=false
 JOIN profiles sp ON sp.id=a.staff_id JOIN profiles ap ON ap.id=a.assigned_by`;
function map(r: Record<string, unknown>): StudioPhotoAssignment { return {
 id:String(r['id']),bookingId:String(r['booking_id']),galleryId:String(r['gallery_id']),photoId:String(r['photo_id']),originalFileName:(r['original_file_name'] as string|null)??null,
 imageUrl:String(r['image_url']),imagePublicId:String(r['image_public_id']),staff:{id:String(r['staff_id']),fullName:String(r['staff_name']),email:String(r['staff_email'])},
 assignedBy:{id:String(r['assigned_by']),fullName:String(r['actor_name'])},status:r['status'] as StudioPhotoAssignment['status'],assignedAt:new Date(r['assigned_at'] as string).toISOString(),
 completedAt:r['completed_at']?new Date(r['completed_at'] as string).toISOString():null,
 editedPhoto:r['edited_image_url']?{imageUrl:String(r['edited_image_url']),imagePublicId:String(r['edited_image_public_id'])}:null,
 }; }
async function history(c: Pick<PoolClient, 'query'>, assignments: StudioPhotoAssignment[]) {
 for (const a of assignments) { const q=await c.query('SELECT id,action,previous_staff_id,staff_id,actor_id,previous_status,status,edited_image_url,edited_image_public_id,created_at FROM studio_photo_assignment_history WHERE assignment_id=$1 ORDER BY created_at,id',[a.id]);
 a.history=q.rows.map((r: Record<string,unknown>):StudioPhotoAssignmentHistory=>({id:String(r['id']),action:r['action'] as StudioPhotoAssignmentHistory['action'],previousStaffId:(r['previous_staff_id'] as string|null)??null,staffId:String(r['staff_id']),actorId:String(r['actor_id']),previousStatus:(r['previous_status'] as string|null)??null,status:String(r['status']),editedImageUrl:(r['edited_image_url'] as string|null)??null,editedImagePublicId:(r['edited_image_public_id'] as string|null)??null,createdAt:new Date(r['created_at'] as string).toISOString()})); }
}
export async function staffList() { const r=await pool.query("SELECT id,full_name AS \"fullName\",email FROM profiles WHERE role IN ('staff','admin','super_admin') AND is_active=true ORDER BY full_name"); return r.rows; }
export async function selectedPhotos(galleryId:string, unassigned=false) { const r=await pool.query(`SELECT p.id,p.image_url AS \"imageUrl\",p.image_public_id AS \"imagePublicId\",p.original_file_name AS \"originalFileName\",p.caption,p.sort_order AS \"sortOrder\",p.created_at AS \"createdAt\",p.updated_at AS \"updatedAt\" FROM studio_gallery_photo_selections s JOIN studio_gallery_photos p ON p.id=s.original_photo_id JOIN studio_booking_galleries g ON g.id=s.gallery_id JOIN studio_bookings b ON b.id=g.booking_id WHERE s.gallery_id=$1 AND b.is_test=false AND g.selection_submitted_at IS NOT NULL ${unassigned?"AND NOT EXISTS (SELECT 1 FROM studio_photo_assignments a WHERE a.photo_id=p.id AND a.status IN ('assigned','in_progress'))":""} ORDER BY p.sort_order,p.created_at`,[galleryId]); return r.rows; }
export async function assign(actorId:string, allocations:Array<{photoId:string;staffId:string}>, reassign=false) { return tx(async c=>{
 const out:StudioPhotoAssignment[]=[];
 for(const x of allocations){
  const pr=await c.query(`SELECT p.id,p.gallery_id,g.booking_id FROM studio_gallery_photos p JOIN studio_booking_galleries g ON g.id=p.gallery_id JOIN studio_gallery_photo_selections s ON s.gallery_id=g.id AND s.original_photo_id=p.id JOIN studio_bookings b ON b.id=g.booking_id AND b.is_test=false WHERE p.id=$1 AND g.selection_submitted_at IS NOT NULL`,[x.photoId]);
  if(!pr.rows[0]) throw AppError.badRequest('Photo must belong to a submitted customer selection');
  const sr=await c.query("SELECT id FROM profiles WHERE id=$1 AND role IN ('staff','admin','super_admin') AND is_active=true",[x.staffId]); if(!sr.rows.length) throw AppError.badRequest('Assignee must be an active staff member or admin');
  const old=await c.query(`${select} WHERE a.photo_id=$1 AND a.status IN ('assigned','in_progress') FOR UPDATE OF a`,[x.photoId]);
  if(old.rows.length&&!reassign) throw AppError.conflict('Photo already has an active assignment');
  if(old.rows.length){ const prev=map(old.rows[0] as Record<string,unknown>); await c.query("UPDATE studio_photo_assignments SET status='reassigned',updated_at=now() WHERE id=$1",[prev.id]); await c.query(`INSERT INTO studio_photo_assignment_history(assignment_id,action,previous_staff_id,staff_id,actor_id,previous_status,status) VALUES($1,'reassigned',$2,$3,$4,$5,'reassigned')`,[prev.id,prev.staff.id,x.staffId,actorId,prev.status]); }
  const ins=await c.query(`INSERT INTO studio_photo_assignments(booking_id,gallery_id,photo_id,staff_id,assigned_by) VALUES($1,$2,$3,$4,$5) RETURNING id`,[pr.rows[0].booking_id,pr.rows[0].gallery_id,x.photoId,x.staffId,actorId]);
  const id=ins.rows[0].id; await c.query(`INSERT INTO studio_photo_assignment_history(assignment_id,action,staff_id,actor_id,status) VALUES($1,$2,$3,$4,'assigned')`,[id,old.rows.length?'reassigned':'assigned',x.staffId,actorId]);
  const q=await c.query(`${select} WHERE a.id=$1`,[id]); out.push(map(q.rows[0] as Record<string,unknown>));
 }
 return out;
 }); }
export async function overview(bookingId:string):Promise<AssignmentOverview>{
 const visible=await pool.query('SELECT 1 FROM studio_bookings WHERE id=$1 AND is_test=false',[bookingId]);
 if(!visible.rows.length)throw AppError.notFound('Studio booking not found');
 const q=await pool.query(`${select} WHERE a.booking_id=$1 AND a.status IN ('assigned','in_progress','completed') ORDER BY a.assigned_at,a.id`,[bookingId]); const assignments=q.rows.map((r:Record<string,unknown>)=>map(r)); await history(pool, assignments);
 const count=await pool.query(`SELECT COUNT(*)::int selected,COUNT(a.id)::int assigned,COUNT(*) FILTER(WHERE a.status='completed')::int completed,COUNT(*) FILTER(WHERE a.status='in_progress')::int in_progress,COUNT(*) FILTER(WHERE a.id IS NOT NULL AND a.status='assigned')::int pending FROM studio_gallery_photo_selections s JOIN studio_booking_galleries g ON g.id=s.gallery_id LEFT JOIN studio_photo_assignments a ON a.photo_id=s.original_photo_id AND a.status IN ('assigned','in_progress','completed') WHERE g.booking_id=$1 AND g.selection_submitted_at IS NOT NULL AND EXISTS (SELECT 1 FROM studio_bookings b WHERE b.id=g.booking_id AND b.is_test=false)`,[bookingId]);
 const staff= new Map<string,AssignmentOverview['staff'][number]>(); for(const a of assignments){let g=staff.get(a.staff.id);if(!g){g={staff:a.staff,counts:{assigned:0,completed:0,inProgress:0,pending:0},assignments:[]};staff.set(a.staff.id,g)}g.assignments.push(a);g.counts.assigned++;if(a.status==='completed')g.counts.completed++;if(a.status==='in_progress')g.counts.inProgress++;if(a.status==='assigned')g.counts.pending++;}
 const n=count.rows[0] as Record<string,number>; const selected=n['selected']??0,assigned=n['assigned']??0; return {bookingId,counts:{selected,assigned,unassigned:selected-assigned,completed:n['completed']??0,inProgress:n['in_progress']??0,pending:n['pending']??0},staff:[...staff.values()],assignments};
}




export async function mine(staffId:string){const r=await pool.query(`${select} WHERE a.staff_id=$1 AND a.status IN ('assigned','in_progress') ORDER BY a.assigned_at`,[staffId]);return r.rows.map((x:Record<string,unknown>)=>map(x));}
export async function update(id:string,actor:string,actorRole:'staff'|'admin'|'super_admin',status:'in_progress'|'completed',edited?:{imageUrl:string;imagePublicId:string}){return tx(async c=>{
 const q=await c.query(`${select} WHERE a.id=$1 FOR UPDATE OF a`,[id]);if(!q.rows[0])throw AppError.notFound('Assignment not found');const prev=map(q.rows[0] as Record<string,unknown>);
 if(actorRole==='staff'&&prev.staff.id!==actor)throw AppError.forbidden('Staff can only update their own assignments');
 if(prev.status==='completed')throw AppError.conflict('Completed assignments are immutable'); if(status==='completed'&&!edited)throw AppError.badRequest('Edited photo URL and public ID are required');
 await c.query(`UPDATE studio_photo_assignments SET status=$2::varchar(20),completed_at=CASE WHEN $2::varchar(20)='completed' THEN now() ELSE NULL END,edited_image_url=COALESCE($3,edited_image_url),edited_image_public_id=COALESCE($4,edited_image_public_id),updated_at=now() WHERE id=$1`,[id,status,edited?.imageUrl??null,edited?.imagePublicId??null]);
 await c.query(`INSERT INTO studio_photo_assignment_history(assignment_id,action,staff_id,actor_id,previous_status,status,edited_image_url,edited_image_public_id) VALUES($1,$2,$3,$3,$4,$2,$5,$6)`,[id,status==='completed'?'completed':'status_changed',prev.staff.id,prev.status,edited?.imageUrl??null,edited?.imagePublicId??null]);
 if(status==='completed'&&edited){ await c.query(`INSERT INTO studio_gallery_edits(gallery_id,original_photo_id,image_url,image_public_id) VALUES($1,$2,$3,$4)`,[prev.galleryId,prev.photoId,edited.imageUrl,edited.imagePublicId]); await enqueueEditedPhotosReadyIfComplete(c,prev.galleryId); }
 const result=await c.query(`${select} WHERE a.id=$1`,[id]); return map(result.rows[0] as Record<string,unknown>);
 });}
