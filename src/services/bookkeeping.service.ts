import type { PoolClient } from 'pg';
import { pool } from '../database/pool.js';
import { AppError } from '../utils/AppError.js';
import { databaseDateToISO } from '../utils/bookkeeping-date.js';
import { fromMinorUnits, toMinorUnits } from '../utils/studio-booking-finance.js';
import { calculateBookingRefund, ZERO_REFUND_ELIGIBILITY_NOTE } from '../utils/booking-refund-calculation.js';
import type {
  accountSchema, budgetSchema, expensePaymentSchema, expenseSchema, expenseUpdateSchema, incomePaymentSchema, manualIncomeSchema, manualIncomeUpdateSchema,
  recurringBillSchema, refundPaymentSchema, refundSchema, transferSchema, vendorSchema,
} from '../validators/bookkeeping.validator.js';
import type { z } from 'zod';

type ManualIncomeInput = z.infer<typeof manualIncomeSchema>;
type ManualIncomeUpdateInput = z.infer<typeof manualIncomeUpdateSchema>;
type IncomePaymentInput = z.infer<typeof incomePaymentSchema>;
type ExpenseInput = z.infer<typeof expenseSchema>;
type ExpenseUpdateInput = z.infer<typeof expenseUpdateSchema>;
type ExpensePaymentInput = z.infer<typeof expensePaymentSchema>;
type RefundInput = z.infer<typeof refundSchema>;
type RefundPaymentInput = z.infer<typeof refundPaymentSchema>;
type VendorInput = z.infer<typeof vendorSchema>;
type AccountInput = z.infer<typeof accountSchema>;
type TransferInput = z.infer<typeof transferSchema>;
type BudgetInput = z.infer<typeof budgetSchema>;
type RecurringBillInput = z.infer<typeof recurringBillSchema>;

function camelCaseResponse<T>(value:T):T {
  if (Array.isArray(value)) return value.map((item) => camelCaseResponse(item)) as T;
  if (value instanceof Date || value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key,item]) => [
    key === 'recurring_due_date' ? 'dueDate' : key === 'outstanding' ? 'outstandingBalance' : key.replace(/_([a-z])/g, (_match, letter:string) => letter.toUpperCase()),
    camelCaseResponse(item),
  ])) as T;
}

const transactionRows = `
  SELECT 'studio:' || p.id::text AS transaction_id, COALESCE(p.approved_at, p.submitted_at, p.created_at)::date AS transaction_date,
    'income'::text AS transaction_type, 'inflow'::text AS direction, COALESCE(p.actual_amount, p.amount)::numeric AS amount,
    p.payment_method::text AS payment_method, (SELECT id FROM bookkeeping_financial_accounts WHERE system_key =
      CASE WHEN p.payment_method = 'paystack' THEN 'paystack_clearing' ELSE 'bank_transfer_clearing' END) AS financial_account_id,
    'studio_booking_payment'::text AS source_type, p.id AS source_id, 'photography'::text AS booking_type, b.id AS booking_id,
    'Studio booking ' || b.booking_reference AS description, NULL::uuid AS from_account_id, NULL::uuid AS to_account_id
  FROM studio_booking_payments p JOIN studio_bookings b ON b.id = p.booking_id
  WHERE p.payment_status = 'paid' AND b.is_test = false AND p.payment_method IN ('paystack', 'bank_transfer')
  UNION ALL
  SELECT 'shared:' || p.id::text, COALESCE(p.approved_at, p.submitted_at, p.created_at)::date,
    'income', 'inflow', COALESCE(p.actual_amount, p.amount)::numeric, p.payment_method::text,
    (SELECT id FROM bookkeeping_financial_accounts WHERE system_key =
      CASE WHEN p.payment_method = 'paystack' THEN 'paystack_clearing' ELSE 'bank_transfer_clearing' END),
    'shared_service_payment', p.id, b.service_type::text, b.id,
    initcap(replace(b.service_type, '_', ' ')) || ' booking ' || b.booking_reference, NULL::uuid, NULL::uuid
  FROM service_booking_payments p JOIN service_bookings b ON b.id = p.booking_id
  WHERE p.payment_status = 'paid' AND b.is_test = false AND p.payment_method IN ('paystack', 'bank_transfer')
  UNION ALL
  SELECT 'manual_income:' || p.id::text, p.paid_on, 'income', 'inflow', p.amount, p.payment_method,
    p.financial_account_id, 'manual_income_payment', p.id, i.service_category, i.id,
    i.customer_name || ' — ' || i.description, NULL::uuid, NULL::uuid
  FROM bookkeeping_manual_income_payments p JOIN bookkeeping_manual_income i ON i.id = p.income_id
  UNION ALL
  SELECT 'expense:' || p.id::text, p.paid_on, 'expense', 'outflow', p.amount, p.payment_method,
    p.financial_account_id, 'expense_payment', p.id, e.service_category, e.id, e.description, NULL::uuid, NULL::uuid
  FROM bookkeeping_expense_payments p JOIN bookkeeping_expenses e ON e.id = p.expense_id
  UNION ALL
  SELECT 'refund_payment:' || rp.id::text, rp.paid_on, 'refund', 'outflow', rp.amount, rp.payment_method,
    rp.financial_account_id, 'refund', r.id, r.booking_type, r.booking_id, r.reason, NULL::uuid, NULL::uuid
  FROM bookkeeping_refund_payments rp JOIN bookkeeping_refunds r ON r.id=rp.refund_id
  WHERE rp.status='paid' AND rp.payment_method<>'rewards'
  UNION ALL
  SELECT 'transfer:' || t.id::text, t.transfer_date, 'transfer', 'internal', t.amount, NULL::text, NULL::uuid,
    'transfer', t.id, NULL::text, NULL::uuid, COALESCE(t.notes, 'Account transfer'), t.from_account_id, t.to_account_id
  FROM bookkeeping_transfers t
  UNION ALL
  SELECT 'studio_fee:' || p.id::text, COALESCE(p.approved_at, p.submitted_at, p.created_at)::date,
    'paystack_fee', 'outflow', p.paystack_fee_amount::numeric, 'paystack'::text,
    (SELECT id FROM bookkeeping_financial_accounts WHERE system_key = 'paystack_clearing'),
    'studio_payment_fee', p.id, 'studio'::text, b.id, 'Paystack fee — Studio booking ' || b.booking_reference,
    NULL::uuid, NULL::uuid
  FROM studio_booking_payments p JOIN studio_bookings b ON b.id = p.booking_id
  WHERE p.payment_status = 'paid' AND p.payment_method = 'paystack' AND p.paystack_fee_amount > 0 AND b.is_test = false
  UNION ALL
  SELECT 'shared_fee:' || p.id::text, COALESCE(p.approved_at, p.submitted_at, p.created_at)::date,
    'paystack_fee', 'outflow', p.paystack_fee_amount::numeric, 'paystack'::text,
    (SELECT id FROM bookkeeping_financial_accounts WHERE system_key = 'paystack_clearing'),
    'shared_payment_fee', p.id, b.service_type::text, b.id,
    'Paystack fee — ' || b.booking_reference, NULL::uuid, NULL::uuid
  FROM service_booking_payments p JOIN service_bookings b ON b.id = p.booking_id
  WHERE p.payment_status = 'paid' AND p.payment_method = 'paystack' AND p.paystack_fee_amount > 0 AND b.is_test = false
`;

async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
async function activity(client: PoolClient, actorId: string, action: string, entityType: string, entityId: string | null, details: Record<string, unknown> = {}) {
  await client.query('INSERT INTO bookkeeping_activity(actor_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5::jsonb)',
    [actorId, action, entityType, entityId, JSON.stringify(details)]);
}
function assertDateRange(from: string, to: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) throw AppError.badRequest('Invalid bookkeeping date range');
}
export async function effectiveDateRange(from?: string, to?: string): Promise<{from:string;to:string;bookkeepingStartDate:string}> {
  const result = await pool.query("SELECT value FROM settings WHERE key='bookkeeping_start_date'");
  const start = (result.rows[0] as {value?:string}|undefined)?.value ?? new Date().toISOString().slice(0,10);
  const today = new Date().toISOString().slice(0,10);
  const end = to ?? today;
  const beginning = from && from > start ? from : start;
  assertDateRange(beginning, end);
  return {from:beginning,to:end,bookkeepingStartDate:start};
}
function pagination(limit?: number, offset?: number) {
  return { limit: Math.min(200, Math.max(1, Math.trunc(limit ?? 50))), offset: Math.max(0, Math.trunc(offset ?? 0)) };
}
function operationKey(value?: string): string {
  if (!value || value.trim().length === 0 || value.length > 120) throw AppError.badRequest('Idempotency-Key header is required and must be 120 characters or fewer');
  return value.trim();
}
async function getSystemAccount(client: PoolClient, key: string): Promise<string> {
  const result = await client.query('SELECT id FROM bookkeeping_financial_accounts WHERE system_key=$1 AND is_active=true', [key]);
  const id = (result.rows[0] as {id:string}|undefined)?.id;
  if (!id) throw AppError.conflict(`The system financial account ${key} is unavailable`);
  return id;
}
async function recordManualIncomePayment(client: PoolClient, incomeId: string, payment: IncomePaymentInput, key: string, actorId: string) {
  const income = await client.query('SELECT total_amount FROM bookkeeping_manual_income WHERE id=$1 FOR UPDATE', [incomeId]);
  if (!income.rows[0]) throw AppError.notFound('Manual income record not found');
  const totals = await client.query('SELECT COALESCE(sum(amount),0) AS paid FROM bookkeeping_manual_income_payments WHERE income_id=$1', [incomeId]);
  const paid = Number((totals.rows[0] as {paid:number}).paid);
  const total = Number((income.rows[0] as {total_amount:number}).total_amount);
  const duplicate = await client.query('SELECT id,income_id FROM bookkeeping_manual_income_payments WHERE idempotency_key=$1', [key]);
  if (duplicate.rows[0]) { if ((duplicate.rows[0] as {income_id:string}).income_id !== incomeId) throw AppError.conflict('Idempotency-Key was already used for another income record'); return (duplicate.rows[0] as {id:string}).id; }
  if (payment.amount > total - paid + 0.001) throw AppError.badRequest('Payment exceeds the manual income outstanding balance');
  const account = await client.query('SELECT id FROM bookkeeping_financial_accounts WHERE id=$1 AND is_active=true', [payment.financialAccountId]);
  if (!account.rows[0]) throw AppError.badRequest('Financial account is not active');
  const inserted = await client.query(`INSERT INTO bookkeeping_manual_income_payments(income_id,amount,paid_on,payment_method,financial_account_id,reference,idempotency_key,recorded_by)
    VALUES($1,$2,$3::date,$4,$5,$6,$7,$8) RETURNING id`, [incomeId,payment.amount,payment.paidOn,payment.paymentMethod,payment.financialAccountId,payment.reference??null,key,actorId]);
  const id = (inserted.rows[0] as {id:string}).id;
  await activity(client,actorId,'payment_added','manual_income',incomeId,{paymentId:id,amount:payment.amount});
  return id;
}
async function recordExpensePayment(client: PoolClient, expenseId: string, payment: ExpensePaymentInput, key: string, actorId: string) {
  const expense = await client.query('SELECT total_amount,recurring_bill_id,recurring_due_date,description FROM bookkeeping_expenses WHERE id=$1 FOR UPDATE', [expenseId]);
  if (!expense.rows[0]) throw AppError.notFound('Expense not found');
  const duplicate = await client.query('SELECT id,expense_id FROM bookkeeping_expense_payments WHERE idempotency_key=$1', [key]);
  if (duplicate.rows[0]) { if ((duplicate.rows[0] as {expense_id:string}).expense_id !== expenseId) throw AppError.conflict('Idempotency-Key was already used for another expense'); return (duplicate.rows[0] as {id:string}).id; }
  const totals = await client.query('SELECT COALESCE(sum(amount),0) AS paid FROM bookkeeping_expense_payments WHERE expense_id=$1', [expenseId]);
  const paid = Number((totals.rows[0] as {paid:number}).paid);
  const total = Number((expense.rows[0] as {total_amount:number}).total_amount);
  if (payment.amount > total - paid + 0.001) throw AppError.badRequest('Payment exceeds the expense outstanding balance');
  const account = await client.query('SELECT id FROM bookkeeping_financial_accounts WHERE id=$1 AND is_active=true', [payment.financialAccountId]);
  if (!account.rows[0]) throw AppError.badRequest('Financial account is not active');
  const inserted = await client.query(`INSERT INTO bookkeeping_expense_payments(expense_id,amount,paid_on,payment_method,financial_account_id,reference,proof_url,idempotency_key,recorded_by)
    VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9) RETURNING id`, [expenseId,payment.amount,payment.paidOn,payment.paymentMethod,payment.financialAccountId,payment.reference??null,payment.proofUrl??null,key,actorId]);
  const id = (inserted.rows[0] as {id:string}).id;
  await activity(client,actorId,'payment_added','expense',expenseId,{paymentId:id,amount:payment.amount});
  const remaining = total - paid - payment.amount;
  const recurringId = (expense.rows[0] as {recurring_bill_id:string|null;recurring_due_date:string|null}).recurring_bill_id;
  if (remaining <= 0.001 && recurringId) await advanceRecurringBill(client, recurringId, actorId);
  return id;
}
function advanceDate(value: Date | string, frequency: string): string {
  const d = new Date(`${databaseDateToISO(value)}T00:00:00.000Z`);
  if (frequency === 'weekly') d.setUTCDate(d.getUTCDate()+7);
  else if (frequency === 'monthly') d.setUTCMonth(d.getUTCMonth()+1);
  else if (frequency === 'quarterly') d.setUTCMonth(d.getUTCMonth()+3);
  else d.setUTCFullYear(d.getUTCFullYear()+1);
  return d.toISOString().slice(0,10);
}
async function generateBillExpense(client: PoolClient, billId: string, actorId: string) {
  const result = await client.query('SELECT * FROM bookkeeping_recurring_bills WHERE id=$1 FOR UPDATE', [billId]);
  const bill = result.rows[0] as Record<string,unknown>|undefined;
  if (!bill) throw AppError.notFound('Recurring bill not found');
  const due = databaseDateToISO(bill['next_due_date'] as Date|string);
  const exists = await client.query('SELECT id FROM bookkeeping_expenses WHERE recurring_bill_id=$1 AND recurring_due_date=$2::date', [billId,due]);
  if (exists.rows[0]) return (exists.rows[0] as {id:string}).id;
  const inserted = await client.query(`INSERT INTO bookkeeping_expenses(category_id,description,total_amount,expense_date,vendor_id,notes,recurring_bill_id,recurring_due_date,recorded_by)
    VALUES($1,$2,$3,$4::date,$5,$6,$7,$4::date,$8) RETURNING id`, [bill['category_id'],bill['name'],bill['amount'],due,bill['vendor_id'],bill['notes'],billId,actorId]);
  const id = (inserted.rows[0] as {id:string}).id;
  await activity(client,actorId,'recurring_expense_generated','expense',id,{recurringBillId:billId,dueDate:due});
  return id;
}
async function advanceRecurringBill(client: PoolClient, billId: string, actorId: string) {
  const r = await client.query('SELECT next_due_date,frequency,end_date,is_active FROM bookkeeping_recurring_bills WHERE id=$1 FOR UPDATE', [billId]);
  if (!r.rows[0]) return;
  const bill = r.rows[0] as {next_due_date:unknown;frequency:string;end_date:unknown;is_active:boolean};
  if (!bill.is_active) return;
  const next = advanceDate(bill.next_due_date as Date|string,bill.frequency);
  if (bill.end_date && next > databaseDateToISO(bill.end_date as Date|string)) {
    await client.query('UPDATE bookkeeping_recurring_bills SET is_active=false WHERE id=$1',[billId]);
    return;
  }
  await client.query('UPDATE bookkeeping_recurring_bills SET next_due_date=$2::date WHERE id=$1',[billId,next]);
  await generateBillExpense(client,billId,actorId);
}

export async function listIncome(from?:string,to?:string,limit?:number,offset?:number) {
  const range=await effectiveDateRange(from,to);const page=pagination(limit,offset);
  const result=await pool.query(`SELECT * FROM (${transactionRows}) tx WHERE tx.transaction_type='income' AND tx.transaction_date BETWEEN $1::date AND $2::date
    ORDER BY tx.transaction_date DESC,tx.transaction_id LIMIT $3 OFFSET $4`,[range.from,range.to,page.limit,page.offset]);
  const count=await pool.query(`SELECT count(*)::int AS total FROM (${transactionRows}) tx WHERE tx.transaction_type='income' AND tx.transaction_date BETWEEN $1::date AND $2::date`,[range.from,range.to]);
  return {items:camelCaseResponse(result.rows),total:Number((count.rows[0] as {total:number}).total),...page,range};
}
export async function listBookingIncome(from?:string,to?:string,limit?:number,offset?:number){const range=await effectiveDateRange(from,to),page=pagination(limit,offset);const r=await pool.query(`SELECT * FROM (SELECT 'studio'::text AS booking_type,b.id AS booking_id,b.booking_reference,COALESCE(b.shoot_cost_snapshot,0)+COALESCE(b.additional_photo_charges,0) AS booking_total,COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM studio_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid'),0) AS contribution_received,COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM studio_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND p.payment_method IN ('paystack','bank_transfer')),0) AS cash_received,(SELECT max(COALESCE(p.approved_at,p.submitted_at,p.created_at)) FROM studio_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND COALESCE(p.approved_at,p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date) AS last_payment_in_range FROM studio_bookings b WHERE b.is_test=false AND EXISTS(SELECT 1 FROM studio_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND COALESCE(p.approved_at,p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date) UNION ALL SELECT b.service_type::text,b.id,b.booking_reference,b.booking_total,COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM service_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid'),0),COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM service_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND p.payment_method IN ('paystack','bank_transfer')),0),(SELECT max(COALESCE(p.approved_at,p.submitted_at,p.created_at)) FROM service_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND COALESCE(p.approved_at,p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date) FROM service_bookings b WHERE b.is_test=false AND EXISTS(SELECT 1 FROM service_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid' AND COALESCE(p.approved_at,p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date)) x ORDER BY last_payment_in_range DESC LIMIT $3 OFFSET $4`,[range.from,range.to,page.limit,page.offset]);return {items:r.rows.map(row=>{const x=row as Record<string,unknown>,total=Number(x['booking_total']),contribution=Number(x['contribution_received']),mapped=camelCaseResponse(x),{outstanding:_outstanding,...fields}=mapped;return {...fields,bookingTotal:total,contributionReceived:contribution,cashReceived:Number(x['cash_received']),outstandingBalance:Math.max(0,total-contribution)};}),...page,range};}
export async function createManualIncome(input:ManualIncomeInput,actorId:string,key:string) {
  const idempotency=operationKey(key);
  return transaction(async client=>{
    const prior=await client.query('SELECT id FROM bookkeeping_manual_income WHERE idempotency_key=$1',[idempotency]);
    if(prior.rows[0])return getManualIncome(client,(prior.rows[0] as {id:string}).id);
    const result=await client.query(`INSERT INTO bookkeeping_manual_income(customer_name,customer_email,customer_phone,service_category,description,total_amount,income_date,notes,idempotency_key,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6,$7::date,$8,$9,$10) RETURNING id`,[input.customerName,input.customerEmail??null,input.customerPhone??null,input.serviceCategory,input.description,input.totalAmount,input.incomeDate,input.notes??null,idempotency,actorId]);
    const id=(result.rows[0] as {id:string}).id;
    if(input.amountReceived>0)await recordManualIncomePayment(client,id,{amount:input.amountReceived,paidOn:input.paymentDate??input.incomeDate,paymentMethod:input.paymentMethod!,financialAccountId:input.financialAccountId!,reference:input.paymentReference??null},`${idempotency.slice(0,108)}:initial`,actorId);
    await activity(client,actorId,'record_created','manual_income',id,{totalAmount:input.totalAmount});
    return getManualIncome(client,id);
  });
}
async function getManualIncome(client:PoolClient,id:string) {
  const r=await client.query(`SELECT i.*,COALESCE(sum(p.amount),0) AS amount_received,
    json_agg(json_build_object('id',p.id,'amount',p.amount,'paidOn',p.paid_on,'paymentMethod',p.payment_method,'financialAccountId',p.financial_account_id,'reference',p.reference,'createdAt',p.created_at) ORDER BY p.paid_on,p.created_at) FILTER(WHERE p.id IS NOT NULL) AS payments
    FROM bookkeeping_manual_income i LEFT JOIN bookkeeping_manual_income_payments p ON p.income_id=i.id WHERE i.id=$1 GROUP BY i.id`,[id]);
  const row=r.rows[0] as Record<string,unknown>|undefined;if(!row)return null;
  const total=Number(row['total_amount']),received=Number(row['amount_received']);
  const mapped=camelCaseResponse(row),{outstanding:_outstanding,...fields}=mapped;
  return {...fields,totalAmount:total,amountReceived:received,outstandingBalance:Math.max(0,total-received),status:received>=total?'paid':received>0?'partially_paid':'unpaid'};
}
export async function updateManualIncome(id:string,input:ManualIncomeUpdateInput,actorId:string){return transaction(async client=>{
  const current=await client.query('SELECT total_amount FROM bookkeeping_manual_income WHERE id=$1 FOR UPDATE',[id]);
  if(!current.rows[0])throw AppError.notFound('Manual income not found');
  const paid=await client.query('SELECT COALESCE(sum(amount),0) AS amount_received FROM bookkeeping_manual_income_payments WHERE income_id=$1',[id]);
  if(input.totalAmount!==undefined&&input.totalAmount<Number((paid.rows[0] as {amount_received:number}).amount_received))throw AppError.badRequest('Total amount cannot be lower than the amount already received');
  const fields:Record<string,string>={customerName:'customer_name',customerEmail:'customer_email',customerPhone:'customer_phone',serviceCategory:'service_category',description:'description',totalAmount:'total_amount',incomeDate:'income_date',notes:'notes'};
  const sets:string[]=[],values:unknown[]=[];
  for(const [key,column] of Object.entries(fields))if(input[key as keyof ManualIncomeUpdateInput]!==undefined){values.push(input[key as keyof ManualIncomeUpdateInput]??null);sets.push(`${column}=$${values.length}${column==='income_date'?'::date':''}`);}
  values.push(id);await client.query(`UPDATE bookkeeping_manual_income SET ${sets.join(',')} WHERE id=$${values.length}` ,values);
  await activity(client,actorId,'record_updated','manual_income',id);return getManualIncome(client,id);
});}
export async function addManualIncomePayment(id:string,input:IncomePaymentInput,actorId:string,key:string){return transaction(async client=>{await recordManualIncomePayment(client,id,input,operationKey(key),actorId);return getManualIncome(client,id);});}
export async function getManualIncomeDetail(id:string){return getManualIncome(pool as unknown as PoolClient,id);}

export async function listExpenses(from?:string,to?:string,categoryId?:string,limit?:number,offset?:number) {
  const range=await effectiveDateRange(from,to);const page=pagination(limit,offset);
  const params=[range.from,range.to,categoryId??null,page.limit,page.offset];
  const result=await pool.query(`SELECT e.*,c.name AS category_name,v.name AS vendor_name,COALESCE(paid.paid,0) AS amount_paid,
    GREATEST(0,e.total_amount-COALESCE(paid.paid,0)) AS outstanding,
    CASE WHEN COALESCE(paid.paid,0)>=e.total_amount THEN 'paid' WHEN COALESCE(paid.paid,0)>0 THEN 'partially_paid' ELSE 'unpaid' END AS status
    FROM bookkeeping_expenses e JOIN bookkeeping_expense_categories c ON c.id=e.category_id LEFT JOIN bookkeeping_vendors v ON v.id=e.vendor_id
    LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM bookkeeping_expense_payments WHERE expense_id=e.id) paid ON true
    WHERE e.expense_date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR e.category_id=$3)
    ORDER BY e.expense_date DESC,e.created_at DESC LIMIT $4 OFFSET $5`,params);
  const count=await pool.query('SELECT count(*)::int AS total FROM bookkeeping_expenses WHERE expense_date BETWEEN $1::date AND $2::date AND ($3::uuid IS NULL OR category_id=$3)',[range.from,range.to,categoryId??null]);
  return {items:camelCaseResponse(result.rows),total:Number((count.rows[0] as {total:number}).total),...page,range};
}
export async function createExpense(input:ExpenseInput,actorId:string,key:string) {
  const idempotency=operationKey(key);
  return transaction(async client=>{
    const prior=await client.query('SELECT id FROM bookkeeping_expenses WHERE idempotency_key=$1',[idempotency]);
    if(prior.rows[0])return getExpense(client,(prior.rows[0] as {id:string}).id);
    const category=await client.query('SELECT id FROM bookkeeping_expense_categories WHERE id=$1 AND is_active=true',[input.categoryId]);if(!category.rows[0])throw AppError.badRequest('Expense category is not active');
    const result=await client.query(`INSERT INTO bookkeeping_expenses(category_id,description,total_amount,expense_date,vendor_id,service_category,notes,receipt_url,idempotency_key,recorded_by)
      VALUES($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10) RETURNING id`,[input.categoryId,input.description,input.totalAmount,input.expenseDate,input.vendorId??null,input.serviceCategory??null,input.notes??null,input.receiptUrl??null,idempotency,actorId]);
    const id=(result.rows[0] as {id:string}).id;
    if(input.amountPaid>0)await recordExpensePayment(client,id,{amount:input.amountPaid,paidOn:input.paymentDate??input.expenseDate,paymentMethod:input.paymentMethod!,financialAccountId:input.financialAccountId!,reference:input.paymentReference??null,proofUrl:input.receiptUrl??null},`${idempotency.slice(0,108)}:initial`,actorId);
    await activity(client,actorId,'record_created','expense',id,{totalAmount:input.totalAmount});
    return getExpense(client,id);
  });
}
async function getExpense(client:PoolClient,id:string) {
  const r=await client.query(`SELECT e.*,c.name AS category_name,v.name AS vendor_name,COALESCE(sum(p.amount),0) AS amount_paid,
    json_agg(json_build_object('id',p.id,'amount',p.amount,'paidOn',p.paid_on,'paymentMethod',p.payment_method,'financialAccountId',p.financial_account_id,'reference',p.reference,'proofUrl',p.proof_url) ORDER BY p.paid_on,p.created_at) FILTER(WHERE p.id IS NOT NULL) AS payments
    FROM bookkeeping_expenses e JOIN bookkeeping_expense_categories c ON c.id=e.category_id LEFT JOIN bookkeeping_vendors v ON v.id=e.vendor_id
    LEFT JOIN bookkeeping_expense_payments p ON p.expense_id=e.id WHERE e.id=$1 GROUP BY e.id,c.name,v.name`,[id]);
  const row=r.rows[0] as Record<string,unknown>|undefined;if(!row)return null;
  const total=Number(row['total_amount']),paid=Number(row['amount_paid']),mapped=camelCaseResponse(row),{outstanding:_outstanding,...fields}=mapped;
  return {...fields,totalAmount:total,amountPaid:paid,outstandingBalance:Math.max(0,total-paid),status:paid>=total?'paid':paid>0?'partially_paid':'unpaid'};
}
export async function updateExpense(id:string,input:ExpenseUpdateInput,actorId:string){return transaction(async client=>{
  const current=await client.query('SELECT total_amount FROM bookkeeping_expenses WHERE id=$1 FOR UPDATE',[id]);
  if(!current.rows[0])throw AppError.notFound('Expense not found');
  const paid=await client.query('SELECT COALESCE(sum(amount),0) AS amount_paid FROM bookkeeping_expense_payments WHERE expense_id=$1',[id]);
  const amountPaid=Number((paid.rows[0] as {amount_paid:number}).amount_paid);
  if(input.totalAmount!==undefined&&input.totalAmount<amountPaid)throw AppError.badRequest('Total amount cannot be lower than the amount already paid');
  if(input.categoryId!==undefined){const category=await client.query('SELECT id FROM bookkeeping_expense_categories WHERE id=$1 AND is_active=true',[input.categoryId]);if(!category.rows[0])throw AppError.badRequest('Expense category is not active');}
  const fields:Record<string,string>={categoryId:'category_id',description:'description',totalAmount:'total_amount',expenseDate:'expense_date',dueDate:'recurring_due_date',vendorId:'vendor_id',serviceCategory:'service_category',notes:'notes',receiptUrl:'receipt_url'};
  const sets:string[]=[],values:unknown[]=[];
  for(const [key,column] of Object.entries(fields))if(input[key as keyof ExpenseUpdateInput]!==undefined){values.push(input[key as keyof ExpenseUpdateInput]??null);sets.push(`${column}=$${values.length}${['expense_date','recurring_due_date'].includes(column)?'::date':''}`);}
  values.push(id);await client.query(`UPDATE bookkeeping_expenses SET ${sets.join(',')} WHERE id=$${values.length}`,values);
  await activity(client,actorId,'record_updated','expense',id);return getExpense(client,id);
});}
export async function addExpensePayment(id:string,input:ExpensePaymentInput,actorId:string,key:string){return transaction(async client=>{await recordExpensePayment(client,id,input,operationKey(key),actorId);return getExpense(client,id);});}
export async function getExpenseDetail(id:string){const client=await pool.connect();try{return await getExpense(client,id);}finally{client.release();}}

export async function listVendors(){const r=await pool.query('SELECT * FROM bookkeeping_vendors ORDER BY is_active DESC,name');return r.rows;}
export async function createVendor(input:VendorInput,actorId:string){return transaction(async client=>{const r=await client.query(`INSERT INTO bookkeeping_vendors(name,contact_person,phone,email,address,notes,is_active,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[input.name,input.contactPerson??null,input.phone??null,input.email??null,input.address??null,input.notes??null,input.isActive??true,actorId]);const row=r.rows[0] as Record<string,unknown>;await activity(client,actorId,'record_created','vendor',String(row['id']));return row;});}
export async function updateVendor(id:string,input:Partial<VendorInput>,actorId:string){return transaction(async client=>{const fields:Record<string,string>={name:'name',contactPerson:'contact_person',phone:'phone',email:'email',address:'address',notes:'notes',isActive:'is_active'};const sets:string[]=[];const values:unknown[]=[];for(const [k,col]of Object.entries(fields)){if(input[k as keyof VendorInput]!==undefined){values.push(input[k as keyof VendorInput]??null);sets.push(`${col}=$${values.length}`);}}if(!sets.length)throw AppError.badRequest('At least one field is required');values.push(id);const r=await client.query(`UPDATE bookkeeping_vendors SET ${sets.join(',')} WHERE id=$${values.length} RETURNING *`,values);if(!r.rows[0])throw AppError.notFound('Vendor not found');await activity(client,actorId,'record_updated','vendor',id);return r.rows[0];});}
export async function vendorPaymentHistory(id:string,from?:string,to?:string){const range=await effectiveDateRange(from,to);const r=await pool.query(`SELECT 'expense' AS source_type,p.id,p.amount,p.paid_on,p.payment_method,p.reference,e.description FROM bookkeeping_expense_payments p JOIN bookkeeping_expenses e ON e.id=p.expense_id WHERE e.vendor_id=$1 AND p.paid_on BETWEEN $2::date AND $3::date ORDER BY p.paid_on DESC`,[id,range.from,range.to]);return r.rows;}

export async function listAccounts(){const range=await effectiveDateRange();const r=await pool.query(`SELECT a.*,COALESCE(m.balance,0) AS ledger_balance FROM bookkeeping_financial_accounts a LEFT JOIN LATERAL (
  SELECT sum(CASE WHEN t.direction='inflow' AND t.financial_account_id=a.id THEN t.amount WHEN t.direction='outflow' AND t.financial_account_id=a.id THEN -t.amount WHEN t.direction='internal' AND t.to_account_id=a.id THEN t.amount WHEN t.direction='internal' AND t.from_account_id=a.id THEN -t.amount ELSE 0 END) AS balance
  FROM (${transactionRows}) t WHERE (t.financial_account_id=a.id OR t.from_account_id=a.id OR t.to_account_id=a.id) AND t.transaction_date BETWEEN $1::date AND $2::date) m ON true ORDER BY a.is_active DESC,a.name`,[range.from,range.to]);return r.rows;}
export async function createAccount(input:AccountInput,actorId:string){return transaction(async client=>{const r=await client.query('INSERT INTO bookkeeping_financial_accounts(name,account_type,currency,notes,is_active,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[input.name,input.accountType,input.currency,input.notes??null,input.isActive??true,actorId]);const row=r.rows[0] as Record<string,unknown>;await activity(client,actorId,'record_created','financial_account',String(row['id']));return row;});}
export async function updateAccount(id:string,input:Partial<AccountInput>,actorId:string){return transaction(async client=>{const fields:Record<string,string>={name:'name',accountType:'account_type',currency:'currency',notes:'notes',isActive:'is_active'};const sets:string[]=[];const values:unknown[]=[];for(const[k,col]of Object.entries(fields)){if(input[k as keyof AccountInput]!==undefined){values.push(input[k as keyof AccountInput]??null);sets.push(`${col}=$${values.length}`);}}if(!sets.length)throw AppError.badRequest('At least one field is required');values.push(id);const r=await client.query(`UPDATE bookkeeping_financial_accounts SET ${sets.join(',')} WHERE id=$${values.length} AND system_key IS NULL RETURNING *`,values);if(!r.rows[0])throw AppError.notFound('Editable financial account not found');await activity(client,actorId,'record_updated','financial_account',id);return r.rows[0];});}
export async function createTransfer(input:TransferInput,actorId:string,key:string){return transaction(async client=>{const idem=operationKey(key);const prior=await client.query('SELECT * FROM bookkeeping_transfers WHERE idempotency_key=$1',[idem]);if(prior.rows[0])return prior.rows[0];const accts=await client.query('SELECT id,currency FROM bookkeeping_financial_accounts WHERE id=ANY($1::uuid[]) AND is_active=true',[ [input.fromAccountId,input.toAccountId] ]);if(accts.rows.length!==2)throw AppError.badRequest('Both financial accounts must be active');if((accts.rows[0] as {currency:string}).currency!==(accts.rows[1] as {currency:string}).currency)throw AppError.badRequest('Transfers require accounts with the same currency');const r=await client.query(`INSERT INTO bookkeeping_transfers(from_account_id,to_account_id,amount,transfer_date,reference,notes,idempotency_key,recorded_by) VALUES($1,$2,$3,$4::date,$5,$6,$7,$8) RETURNING *`,[input.fromAccountId,input.toAccountId,input.amount,input.transferDate,input.reference??null,input.notes??null,idem,actorId]);const row=r.rows[0] as Record<string,unknown>;await activity(client,actorId,'transfer_recorded','transfer',String(row['id']),{amount:input.amount});return row;});}

export async function listCategories(){const r=await pool.query('SELECT * FROM bookkeeping_expense_categories ORDER BY is_active DESC,name');return camelCaseResponse(r.rows);}
export async function createCategory(name:string,actorId:string){return transaction(async client=>{const r=await client.query('INSERT INTO bookkeeping_expense_categories(name) VALUES($1) RETURNING *',[name.trim()]);const row=r.rows[0] as Record<string,unknown>;await activity(client,actorId,'record_created','expense_category',String(row['id']));return camelCaseResponse(row);});}
export async function updateCategory(id:string,input:{name?:string;isActive?:boolean},actorId:string){return transaction(async client=>{const r=await client.query('UPDATE bookkeeping_expense_categories SET name=COALESCE($2,name),is_active=COALESCE($3,is_active) WHERE id=$1 RETURNING *',[id,input.name??null,input.isActive??null]);if(!r.rows[0])throw AppError.notFound('Expense category not found');await activity(client,actorId,'record_updated','expense_category',id);return camelCaseResponse(r.rows[0]);});}

export async function listTransactions(from?:string,to?:string,type?:string,limit?:number,offset?:number){const range=await effectiveDateRange(from,to),page=pagination(limit,offset);const r=await pool.query(`SELECT * FROM (${transactionRows}) t WHERE t.transaction_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR t.transaction_type=$3) ORDER BY t.transaction_date DESC,t.transaction_id LIMIT $4 OFFSET $5`,[range.from,range.to,type??null,page.limit,page.offset]);const c=await pool.query(`SELECT count(*)::int AS total FROM (${transactionRows}) t WHERE t.transaction_date BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR t.transaction_type=$3)`,[range.from,range.to,type??null]);return {items:camelCaseResponse(r.rows),total:Number((c.rows[0] as {total:number}).total),...page,range};}

const budgetMetricsFrom = `FROM bookkeeping_budgets b
  JOIN bookkeeping_expense_categories c ON c.id=b.category_id
  LEFT JOIN LATERAL (
    SELECT sum(e.total_amount) AS spent
    FROM bookkeeping_expenses e
    WHERE e.category_id=b.category_id AND e.expense_date BETWEEN b.start_date AND b.end_date
  ) s ON true`;
const budgetMetricsSelect = `SELECT b.*,c.name AS category_name,b.amount AS budget_allocation,
  COALESCE(s.spent,0) AS actual_spent,COALESCE(s.spent,0) AS total_spent,
  b.amount-COALESCE(s.spent,0) AS remaining,b.amount-COALESCE(s.spent,0) AS remaining_balance,
  GREATEST(0,COALESCE(s.spent,0)-b.amount) AS over_budget,
  CASE WHEN b.amount=0 THEN 0 ELSE round(COALESCE(s.spent,0)*100/b.amount,2) END AS spending_percentage,
  CASE WHEN b.amount=0 THEN 0 ELSE round(COALESCE(s.spent,0)*100/b.amount,2) END AS percentage_used
  ${budgetMetricsFrom}`;
function mapBudgetResponse(row:unknown){const mapped=camelCaseResponse(row) as Record<string,unknown>;for(const field of ['amount','budgetAllocation','actualSpent','totalSpent','remaining','remainingBalance','overBudget','spendingPercentage','percentageUsed'])mapped[field]=Number(mapped[field]??0);return mapped;}
async function getBudget(client:PoolClient,id:string){const r=await client.query(`${budgetMetricsSelect} WHERE b.id=$1`,[id]);return r.rows[0]?mapBudgetResponse(r.rows[0]):null;}
export async function listBudgets(from?:string,to?:string){const range=await effectiveDateRange(from,to);const r=await pool.query(`${budgetMetricsSelect} WHERE b.end_date >= $1::date AND b.start_date <= $2::date ORDER BY b.start_date DESC,c.name`,[range.from,range.to]);return r.rows.map(mapBudgetResponse);}
export async function createBudget(input:BudgetInput,actorId:string){return transaction(async client=>{const exists=await client.query('SELECT id FROM bookkeeping_budgets WHERE category_id=$1 AND start_date=$2::date AND end_date=$3::date',[input.categoryId,input.startDate,input.endDate]);if(exists.rows[0])throw AppError.conflict('A budget already exists for this category and date period');const r=await client.query(`INSERT INTO bookkeeping_budgets(name,category_id,amount,start_date,end_date,period_type,notes,created_by) VALUES($1,$2,$3,$4::date,$5::date,$6,$7,$8) RETURNING id`,[input.name,input.categoryId,input.amount,input.startDate,input.endDate,input.periodType,input.notes??null,actorId]);const id=(r.rows[0] as {id:string}).id;await activity(client,actorId,'budget_created','budget',id);return getBudget(client,id);});}
export async function updateBudget(id:string,input:Partial<BudgetInput>,actorId:string){const fields:Record<string,string>={name:'name',categoryId:'category_id',amount:'amount',startDate:'start_date',endDate:'end_date',periodType:'period_type',notes:'notes'};return transaction(async client=>{const sets:string[]=[],values:unknown[]=[];for(const[k,col]of Object.entries(fields)){if(input[k as keyof BudgetInput]!==undefined){values.push(input[k as keyof BudgetInput]??null);sets.push(`${col}=$${values.length}`);}}if(!sets.length)throw AppError.badRequest('At least one field is required');values.push(id);const r=await client.query(`UPDATE bookkeeping_budgets SET ${sets.join(',')} WHERE id=$${values.length} RETURNING id`,values);if(!r.rows[0])throw AppError.notFound('Budget not found');await activity(client,actorId,'budget_updated','budget',id);return getBudget(client,id);});}

export async function listRecurringBills(){const r=await pool.query('SELECT b.*,c.name AS category_name,v.name AS vendor_name FROM bookkeeping_recurring_bills b JOIN bookkeeping_expense_categories c ON c.id=b.category_id LEFT JOIN bookkeeping_vendors v ON v.id=b.vendor_id ORDER BY b.next_due_date');return r.rows;}
export async function createRecurringBill(input:RecurringBillInput,actorId:string){return transaction(async client=>{const r=await client.query(`INSERT INTO bookkeeping_recurring_bills(name,category_id,vendor_id,amount,frequency,next_due_date,start_date,end_date,notes,is_active,created_by) VALUES($1,$2,$3,$4,$5,$6::date,$7::date,$8::date,$9,$10,$11) RETURNING *`,[input.name,input.categoryId,input.vendorId??null,input.amount,input.frequency,input.nextDueDate,input.startDate,input.endDate??null,input.notes??null,input.isActive??true,actorId]);const row=r.rows[0] as Record<string,unknown>;await activity(client,actorId,'recurring_bill_created','recurring_bill',String(row['id']));if(row['is_active'])await generateBillExpense(client,String(row['id']),actorId);return row;});}
export async function updateRecurringBill(id:string,input:Partial<RecurringBillInput>,actorId:string){const fields:Record<string,string>={name:'name',categoryId:'category_id',vendorId:'vendor_id',amount:'amount',frequency:'frequency',nextDueDate:'next_due_date',startDate:'start_date',endDate:'end_date',notes:'notes',isActive:'is_active'};return transaction(async client=>{const sets:string[]=[],values:unknown[]=[];for(const[k,col]of Object.entries(fields)){if(input[k as keyof RecurringBillInput]!==undefined){values.push(input[k as keyof RecurringBillInput]??null);sets.push(`${col}=$${values.length}`);}}if(!sets.length)throw AppError.badRequest('At least one field is required');values.push(id);const r=await client.query(`UPDATE bookkeeping_recurring_bills SET ${sets.join(',')} WHERE id=$${values.length} RETURNING *`,values);if(!r.rows[0])throw AppError.notFound('Recurring bill not found');await activity(client,actorId,'recurring_bill_updated','recurring_bill',id);return r.rows[0];});}
export async function generateRecurringBillExpense(id:string,actorId:string){return transaction(async client=>{const expenseId=await generateBillExpense(client,id,actorId);return getExpense(client,expenseId);});}

async function bookingFinancials(client:PoolClient,type:'studio'|'shared_service',id:string){
  const sql=type==='studio'
    ? `SELECT b.id,b.booking_reference,COALESCE(b.shoot_cost_snapshot,b.booking_total,0)+COALESCE(b.additional_photo_charges,0) AS total,b.is_test FROM studio_bookings b WHERE b.id=$1 FOR UPDATE`
    : `SELECT b.id,b.booking_reference,b.booking_total AS total,b.is_test FROM service_bookings b WHERE b.id=$1 FOR UPDATE`;
  const br=await client.query(sql,[id]);
  if(!br.rows[0])throw AppError.notFound('Booking not found');
  const booking=br.rows[0] as {id:string;booking_reference:string;total:number;is_test:boolean};
  if(booking.is_test)throw AppError.badRequest('Test bookings cannot be refunded');
  const paymentTable=type==='studio'?'studio_booking_payments':'service_booking_payments';
  const result=await client.query(`SELECT id,payment_method,payment_reference,COALESCE(actual_amount,amount) AS amount
    FROM ${paymentTable} WHERE booking_id=$1 AND payment_status='paid' AND payment_method IN ('paystack','bank_transfer','rewards')`,[id]);
  const payments=result.rows as Array<{id:string;payment_method:string;payment_reference:string;amount:number}>;
  const cashReceived=payments.filter(p=>p.payment_method==='paystack'||p.payment_method==='bank_transfer').reduce((sum,p)=>sum+Number(p.amount),0);
  const rewardsUsed=payments.filter(p=>p.payment_method==='rewards').reduce((sum,p)=>sum+Number(p.amount),0);
  return {booking,cashReceived,rewardsUsed,payments};
}
async function paidRefundTotal(client:PoolClient,type:'studio'|'shared_service',bookingId:string){const r=await client.query("SELECT COALESCE(sum(rp.amount),0) AS amount FROM bookkeeping_refund_payments rp JOIN bookkeeping_refunds r ON r.id=rp.refund_id WHERE r.booking_type=$1 AND r.booking_id=$2 AND rp.status='paid' AND rp.payment_method<>'rewards'",[type,bookingId]);return Number((r.rows[0] as {amount:number}).amount);}
async function detailedRefund(client:PoolClient,id:string){const r=await client.query(`SELECT r.*,json_agg(json_build_object('id',p.id,'amount',p.amount,'paidOn',p.paid_on,'paymentMethod',p.payment_method,'financialAccountId',p.financial_account_id,'sourcePaymentId',p.source_payment_id,'status',p.status,'proofUrl',p.proof_url,'createdAt',p.created_at,'updatedAt',p.updated_at) ORDER BY p.created_at) FILTER(WHERE p.id IS NOT NULL) AS payments FROM bookkeeping_refunds r LEFT JOIN bookkeeping_refund_payments p ON p.refund_id=r.id WHERE r.id=$1 GROUP BY r.id`,[id]);const row=r.rows[0] as Record<string,unknown>|undefined;return row?{...row,eligibility_note:Number(row['amount'])===0?ZERO_REFUND_ELIGIBILITY_NOTE:null}:null;}
export async function listRefunds(from?:string,to?:string,status?:string){const range=await effectiveDateRange(from,to);const r=await pool.query(`SELECT r.*,COALESCE(sb.booking_reference,ss.booking_reference) AS booking_reference,COALESCE(sb.customer_id,ss.customer_id) AS customer_id,p.full_name AS customer_name,p.email AS customer_email,ss.service_type,COALESCE(sb.booking_date,ss.booking_date)::text AS booking_date,COALESCE(sb.booking_total,ss.booking_total,0) AS booking_total,COALESCE(sb.shoot_cost_snapshot+sb.additional_photo_charges,sb.booking_total,ss.booking_total,0) AS actual_booking_total,COALESCE((SELECT json_agg(json_build_object('id',bp.id,'paymentMethod',bp.payment_method,'paymentReference',bp.payment_reference,'amount',bp.amount,'actualAmount',bp.actual_amount,'paymentStatus',bp.payment_status,'createdAt',bp.created_at) ORDER BY bp.created_at) FROM studio_booking_payments bp WHERE r.booking_type='studio' AND bp.booking_id=r.booking_id),(SELECT json_agg(json_build_object('id',bp.id,'paymentMethod',bp.payment_method,'paymentReference',bp.payment_reference,'amount',bp.amount,'actualAmount',bp.actual_amount,'paymentStatus',bp.payment_status,'createdAt',bp.created_at) ORDER BY bp.created_at) FROM service_booking_payments bp WHERE r.booking_type='shared_service' AND bp.booking_id=r.booking_id),'[]'::json) AS booking_payments,COALESCE((SELECT json_agg(json_build_object('id',rp.id,'amount',rp.amount,'paidOn',rp.paid_on,'paymentMethod',rp.payment_method,'financialAccountId',rp.financial_account_id,'sourcePaymentId',rp.source_payment_id,'status',rp.status,'proofUrl',rp.proof_url,'createdAt',rp.created_at,'updatedAt',rp.updated_at) ORDER BY rp.created_at) FROM bookkeeping_refund_payments rp WHERE rp.refund_id=r.id),'[]'::json) AS refund_payments FROM bookkeeping_refunds r LEFT JOIN studio_bookings sb ON r.booking_type='studio' AND sb.id=r.booking_id LEFT JOIN service_bookings ss ON r.booking_type='shared_service' AND ss.id=r.booking_id LEFT JOIN profiles p ON p.id=COALESCE(sb.customer_id,ss.customer_id) WHERE COALESCE(r.refund_date,r.created_at::date) BETWEEN $1::date AND $2::date AND ($3::text IS NULL OR r.status=$3) ORDER BY r.created_at DESC`,[range.from,range.to,status??null]);return r.rows.map(row=>({...row,eligibility_note:Number((row as Record<string,unknown>)['amount'])===0?ZERO_REFUND_ELIGIBILITY_NOTE:null}));}
export async function createRefund(input:RefundInput,actorId:string,key:string){
  return transaction(async client=>{
    const idem=operationKey(key);
    const old=await client.query('SELECT id FROM bookkeeping_refunds WHERE idempotency_key=$1',[idem]);
    if(old.rows[0])return detailedRefund(client,String((old.rows[0] as {id:string}).id));
    const {booking,cashReceived,rewardsUsed,payments}=await bookingFinancials(client,input.bookingType,input.bookingId);
    if(input.sourcePaymentId&&!payments.some(p=>p.id===input.sourcePaymentId&&(p.payment_method==='paystack'||p.payment_method==='bank_transfer'))){
      throw AppError.badRequest('Source payment must be a successful cash payment for this booking');
    }
    const existing=await client.query("SELECT id FROM bookkeeping_refunds WHERE booking_type=$1 AND booking_id=$2 AND status IN ('pending','approved','processing')",[input.bookingType,input.bookingId]);
    if(existing.rows[0])throw AppError.conflict('A refund request is already active for this booking');
    const prior=await paidRefundTotal(client,input.bookingType,input.bookingId);
    const calculation=calculateBookingRefund({bookingTotal:Number(booking.total),successfulCashPayments:cashReceived,rewardsUsed,priorSuccessfulRefunds:prior});
    const amount=input.amount??calculation.calculatedAmount;
    if(amount<=0)throw AppError.conflict('No eligible refundable amount is available for this booking');
    if(toMinorUnits(amount)>toMinorUnits(calculation.calculatedAmount))throw AppError.badRequest('Refund amount exceeds the eligible refundable amount');
    const inserted=await client.query(`INSERT INTO bookkeeping_refunds(booking_type,booking_id,source_payment_id,amount,policy_percentage,calculated_amount,exceeds_received,reason,idempotency_key,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6,false,$7,$8,$9) RETURNING id`,[input.bookingType,input.bookingId,input.sourcePaymentId??null,amount,calculation.policyPercentage,calculation.calculatedAmount,input.reason,idem,actorId]);
    const id=(inserted.rows[0] as {id:string}).id;
    await activity(client,actorId,'refund_created','refund',id,{amount,calculatedAmount:calculation.calculatedAmount,cashReceived,rewardsUsed});
    return detailedRefund(client,id);
  });
}
export async function decideRefund(id:string,decision:'approved'|'rejected',actorId:string,reason?:string){
  return transaction(async client=>{
    const r=await client.query('SELECT * FROM bookkeeping_refunds WHERE id=$1 FOR UPDATE',[id]);
    const refund=r.rows[0] as Record<string,unknown>|undefined;
    if(!refund)throw AppError.notFound('Refund not found');
    if(refund['status']!=='pending')throw AppError.conflict('Only pending refunds can be reviewed');
    if(decision==='approved'){
      const type=refund['booking_type'] as 'studio'|'shared_service';
      const {booking,cashReceived,rewardsUsed}=await bookingFinancials(client,type,String(refund['booking_id']));
      const prior=await paidRefundTotal(client,type,String(refund['booking_id']));
      const calculation=calculateBookingRefund({bookingTotal:Number(booking.total),successfulCashPayments:cashReceived,rewardsUsed,priorSuccessfulRefunds:prior});
      if(toMinorUnits(Number(refund['amount']))>toMinorUnits(calculation.calculatedAmount))throw AppError.badRequest('Refund exceeds the currently eligible amount');
    }
    await client.query('UPDATE bookkeeping_refunds SET status=$2,reviewed_by=$3,reviewed_at=now(),decision_note=$4 WHERE id=$1',[id,decision,actorId,reason??null]);
    await activity(client,actorId,decision==='approved'?'refund_approved':'refund_rejected','refund',id,{reason:reason??null});
    return detailedRefund(client,id);
  });
}
export async function payRefund(id:string,input:RefundPaymentInput,actorId:string,key:string){
  const idem=operationKey(key);
  return transaction(async client=>{
    const prior=await client.query('SELECT refund_id FROM bookkeeping_refund_payments WHERE idempotency_key=$1',[idem]);
    if(prior.rows[0]){
      if((prior.rows[0] as {refund_id:string}).refund_id!==id)throw AppError.conflict('Idempotency-Key was already used for another refund');
      return detailedRefund(client,id);
    }
    const r=await client.query('SELECT * FROM bookkeeping_refunds WHERE id=$1 FOR UPDATE',[id]);
    const refund=r.rows[0] as Record<string,unknown>|undefined;
    if(!refund)throw AppError.notFound('Refund not found');
    if(!['approved','failed'].includes(String(refund['status'])))throw AppError.conflict('Only approved or failed refunds can be recorded');
    const totals=await client.query("SELECT COALESCE(sum(amount),0) AS paid FROM bookkeeping_refund_payments WHERE refund_id=$1 AND status='paid'",[id]);
    const paid=Number((totals.rows[0] as {paid:number}).paid);
    if(toMinorUnits(input.amount)>toMinorUnits(Number(refund['amount'])-paid))throw AppError.badRequest('Payment exceeds the approved refund balance');
    const account=await client.query('SELECT id FROM bookkeeping_financial_accounts WHERE id=$1 AND is_active=true AND currency=$2',[input.financialAccountId,'NGN']);
    if(!account.rows[0])throw AppError.badRequest('Financial account must be active and use NGN');
    if(input.sourcePaymentId){
      const type=refund['booking_type'] as 'studio'|'shared_service';
      const table=type==='studio'?'studio_booking_payments':'service_booking_payments';
      const source=await client.query(`SELECT COALESCE(actual_amount,amount) AS amount FROM ${table} WHERE id=$1 AND booking_id=$2 AND payment_method IN ('paystack','bank_transfer') AND payment_status='paid' FOR UPDATE`,[input.sourcePaymentId,refund['booking_id']]);
      if(!source.rows[0])throw AppError.badRequest('Source payment must be a successful cash payment for this booking');
      const allocated=await client.query("SELECT COALESCE(sum(amount),0) AS amount FROM bookkeeping_refund_payments WHERE source_payment_id=$1 AND status IN ('paid','pending','processing')",[input.sourcePaymentId]);
      if(toMinorUnits(input.amount)>toMinorUnits(Number((source.rows[0] as {amount:number}).amount)-Number((allocated.rows[0] as {amount:number}).amount)))throw AppError.badRequest('Refund amount exceeds the unrefunded source payment amount');
    }
    const inserted=await client.query(`INSERT INTO bookkeeping_refund_payments(refund_id,amount,paid_on,payment_method,financial_account_id,source_payment_id,status,proof_url,idempotency_key,recorded_by)
      VALUES($1,$2,$3::date,$4,$5,$6,'paid',$7,$8,$9) RETURNING id`,[id,input.amount,input.refundDate,input.paymentMethod,input.financialAccountId,input.sourcePaymentId??null,input.proofUrl??null,idem,actorId]);
    const paidTotal=await client.query("SELECT COALESCE(sum(amount),0) AS amount FROM bookkeeping_refund_payments WHERE refund_id=$1 AND status='paid'",[id]);
    const complete=toMinorUnits(Number((paidTotal.rows[0] as {amount:number}).amount))>=toMinorUnits(Number(refund['amount']));
    await client.query("UPDATE bookkeeping_refunds SET status=CASE WHEN $2 THEN 'paid' ELSE 'approved' END,refund_date=CASE WHEN $2 THEN COALESCE(refund_date,$3::date) ELSE refund_date END,payment_method=$4,financial_account_id=$5,proof_url=$6 WHERE id=$1",[id,complete,input.refundDate,input.paymentMethod,input.financialAccountId,input.proofUrl??null]);
    await activity(client,actorId,'refund_payment_recorded','refund',id,{amount:input.amount,paymentMethod:input.paymentMethod,paymentId:(inserted.rows[0] as {id:string}).id});
    return detailedRefund(client,id);
  });
}
export async function overview(from?:string,to?:string){const range=await effectiveDateRange(from,to);const sums=await pool.query(`SELECT transaction_type,sum(amount) AS amount FROM (${transactionRows}) t WHERE transaction_date BETWEEN $1::date AND $2::date GROUP BY transaction_type`,[range.from,range.to]);const map=new Map<string,number>();for(const row of sums.rows as Array<{transaction_type:string;amount:string}> )map.set(row.transaction_type,Number(row.amount));const outstanding=await outstandingBookings(range.from,range.to);const pending=await pool.query(`SELECT (SELECT count(*) FROM studio_booking_payments p JOIN studio_bookings b ON b.id=p.booking_id WHERE p.payment_status IN ('initializing','pending','pending_approval') AND b.is_test=false AND COALESCE(p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date)+(SELECT count(*) FROM service_booking_payments p JOIN service_bookings b ON b.id=p.booking_id WHERE p.payment_status IN ('initializing','pending','pending_approval') AND b.is_test=false AND COALESCE(p.submitted_at,p.created_at)::date BETWEEN $1::date AND $2::date) AS count`,[range.from,range.to]);const income=map.get('income')??0,expenses=map.get('expense')??0,refunds=map.get('refund')??0,fees=map.get('paystack_fee')??0;return camelCaseResponse({range,totalReceived:income,totalExpensesPaid:expenses,refundsPaid:refunds,paystackFees:fees,netProfit:income-expenses-refunds-fees,outstandingBookingBalances:outstanding.reduce((s,x)=>s+x.outstanding,0),paymentsAwaitingConfirmation:Number((pending.rows[0] as {count:number}).count),charts:await chartData(range.from,range.to)});}
async function outstandingBookings(from:string,to:string){const r=await pool.query(`SELECT booking_type,booking_id,booking_reference,total,received,GREATEST(0,total-received) AS outstanding FROM (SELECT 'studio' AS booking_type,b.id AS booking_id,b.booking_reference,COALESCE(b.shoot_cost_snapshot,0)+COALESCE(b.additional_photo_charges,0) AS total,COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM studio_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid'),0) AS received FROM studio_bookings b WHERE b.is_test=false AND b.created_at::date BETWEEN $1::date AND $2::date UNION ALL SELECT 'shared_service',b.id,b.booking_reference,b.booking_total,COALESCE((SELECT sum(COALESCE(p.actual_amount,p.amount)) FROM service_booking_payments p WHERE p.booking_id=b.id AND p.payment_status='paid'),0) FROM service_bookings b WHERE b.is_test=false AND b.created_at::date BETWEEN $1::date AND $2::date) x WHERE total>received ORDER BY outstanding DESC`,[from,to]);return r.rows.map(row=>({...row,total:Number((row as Record<string,unknown>)['total']),received:Number((row as Record<string,unknown>)['received']),outstanding:Number((row as Record<string,unknown>)['outstanding'])}));}
function monthKey(value:Date|string):string{return databaseDateToISO(value);}
async function chartData(from:string,to:string){const r=await pool.query(`SELECT date_trunc('month',transaction_date)::date AS month,transaction_type,sum(amount) AS amount FROM (${transactionRows}) t WHERE transaction_date BETWEEN $1::date AND $2::date GROUP BY 1,2`,[from,to]);const actual=new Map<string,Map<string,number>>();for(const row of r.rows as Array<{month:Date|string;transaction_type:string;amount:string}>){const key=monthKey(row.month);if(!actual.has(key))actual.set(key,new Map());actual.get(key)!.set(row.transaction_type,Number(row.amount));}const months=[] as Array<Record<string,number|string>>;const start=new Date(`${from}T00:00:00Z`),end=new Date(`${to}T00:00:00Z`);const d=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),1));while(d<=end){const key=d.toISOString().slice(0,10),m=actual.get(key)??new Map<string,number>(),income=m.get('income')??0,expense=m.get('expense')??0,refund=m.get('refund')??0,fee=m.get('paystack_fee')??0;months.push({month:key,income,expenses:expense,refunds:refund,paystackFees:fee,profit:income-expense-refund-fee});d.setUTCMonth(d.getUTCMonth()+1);}return {monthly:months,incomeByService:await groupBy('service_category','income',from,to),expensesByCategory:await groupBy('category_name','expense',from,to),paymentMethods:await pool.query(`SELECT payment_method,sum(amount) AS amount FROM (${transactionRows}) t WHERE transaction_type='income' AND transaction_date BETWEEN $1::date AND $2::date GROUP BY payment_method`,[from,to]).then(x=>x.rows),refunds:await pool.query("SELECT r.status,sum(rp.amount) AS amount FROM bookkeeping_refunds r LEFT JOIN bookkeeping_refund_payments rp ON rp.refund_id=r.id AND rp.status='paid' AND rp.payment_method<>'rewards' WHERE COALESCE(r.refund_date,r.created_at::date) BETWEEN $1::date AND $2::date GROUP BY r.status",[from,to]).then(x=>x.rows)};}
async function groupBy(field:'service_category'|'category_name',type:string,from:string,to:string){const sql=field==='category_name'?`SELECT c.name AS label,sum(p.amount) AS amount FROM bookkeeping_expense_payments p JOIN bookkeeping_expenses e ON e.id=p.expense_id JOIN bookkeeping_expense_categories c ON c.id=e.category_id WHERE p.paid_on BETWEEN $1::date AND $2::date GROUP BY c.name ORDER BY amount DESC`:`SELECT booking_type AS label,sum(amount) AS amount FROM (${transactionRows}) t WHERE transaction_type=$3 AND transaction_date BETWEEN $1::date AND $2::date GROUP BY booking_type ORDER BY amount DESC`;return (await pool.query(sql,field==='category_name'?[from,to]:[from,to,type])).rows;}
export async function report(type:string,from?:string,to?:string){
  const range=await effectiveDateRange(from,to);
  if(type==='outstanding-bookings')return {range,items:await outstandingBookings(range.from,range.to)};
  if(type==='budget-performance')return {range,items:await listBudgets(range.from,range.to)};
  if(type==='income-by-service')return {range,items:await groupBy('service_category','income',range.from,range.to)};
  if(type==='expenses-by-category')return {range,items:await groupBy('category_name','expense',range.from,range.to)};
  if(type==='payment-methods')return {range,items:await pool.query(`SELECT payment_method,sum(amount) AS amount,count(*)::int AS count FROM (${transactionRows}) t WHERE transaction_type='income' AND transaction_date BETWEEN $1::date AND $2::date GROUP BY payment_method`,[range.from,range.to]).then(x=>x.rows)};
  if(type==='refunds')return {range,items:await listRefunds(range.from,range.to)};
  if(type==='service-profitability')return {range,items:await pool.query(`SELECT s.service_category,COALESCE(i.income,0) AS income,COALESCE(e.expense,0) AS direct_expenses,COALESCE(i.income,0)-COALESCE(e.expense,0) AS contribution FROM (SELECT unnest(ARRAY['photography','makeup','videography','rentals','other_income']) AS service_category) s LEFT JOIN (SELECT booking_type AS service_category,sum(amount) AS income FROM (${transactionRows}) t WHERE transaction_type='income' AND transaction_date BETWEEN $1::date AND $2::date GROUP BY booking_type) i USING(service_category) LEFT JOIN (SELECT COALESCE(service_category,'other') AS service_category,sum(p.amount) AS expense FROM bookkeeping_expense_payments p JOIN bookkeeping_expenses x ON x.id=p.expense_id WHERE p.paid_on BETWEEN $1::date AND $2::date GROUP BY COALESCE(service_category,'other')) e USING(service_category)`,[range.from,range.to]).then(x=>x.rows)};
  if(type==='monthly'||type==='yearly'){const months=await chartData(range.from,range.to).then(x=>x.monthly);if(type==='monthly')return {range,items:months};const years=new Map<number,{income:number;expenses:number;refunds:number;paystackFees:number;profit:number}>();for(const row of months){const y=Number(String(row['month']).slice(0,4)),v=years.get(y)??{income:0,expenses:0,refunds:0,paystackFees:0,profit:0};v.income+=Number(row['income']);v.expenses+=Number(row['expenses']);v.refunds+=Number(row['refunds']);v.paystackFees+=Number(row['paystackFees']);v.profit+=Number(row['profit']);years.set(y,v);}return {range,items:[...years].map(([year,values])=>({year,...values}))};}
  const sums=await pool.query(`SELECT transaction_type,sum(amount) AS amount FROM (${transactionRows}) t WHERE transaction_date BETWEEN $1::date AND $2::date GROUP BY transaction_type`,[range.from,range.to]);
  const vals=new Map<string,number>();for(const row of sums.rows as Array<{transaction_type:string;amount:string}>)vals.set(row.transaction_type,Number(row.amount));
  const income=vals.get('income')??0,expense=vals.get('expense')??0,refund=vals.get('refund')??0,fee=vals.get('paystack_fee')??0;
  return {range,income,expenses:expense,refunds:refund,paystackFees:fee,netProfit:income-expense-refund-fee};
}
export async function listActivity(from?:string,to?:string,limit?:number,offset?:number){const range=await effectiveDateRange(from,to),page=pagination(limit,offset);const r=await pool.query(`SELECT a.*,p.full_name AS actor_name,p.email AS actor_email FROM bookkeeping_activity a JOIN profiles p ON p.id=a.actor_id WHERE a.created_at::date BETWEEN $1::date AND $2::date ORDER BY a.created_at DESC LIMIT $3 OFFSET $4`,[range.from,range.to,page.limit,page.offset]);const c=await pool.query('SELECT count(*)::int AS total FROM bookkeeping_activity WHERE created_at::date BETWEEN $1::date AND $2::date',[range.from,range.to]);return {items:r.rows,total:Number((c.rows[0] as {total:number}).total),...page,range};}
