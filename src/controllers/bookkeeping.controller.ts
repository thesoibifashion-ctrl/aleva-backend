import type { Request, Response, NextFunction } from 'express';
import { sendSuccess } from '../utils/response.js';
import { HttpStatus, type HttpStatusCode } from '../types/api.types.js';
import * as service from '../services/bookkeeping.service.js';
import { AppError } from '../utils/AppError.js';
import { camelCaseBookkeepingResponse } from '../utils/bookkeeping-response.js';
import {
  accountSchema, budgetSchema, expensePaymentSchema, expenseSchema, incomePaymentSchema, manualIncomeSchema,
  recurringBillSchema, refundDecisionSchema, refundPaymentSchema, refundSchema, transferSchema, updateSchema, vendorSchema,
  manualIncomeUpdateSchema, expenseUpdateSchema, refundRejectionSchema,
  bookkeepingDateSchema,
} from '../validators/bookkeeping.validator.js';
import { z } from 'zod';

const idSchema=z.string().uuid();
function parse<T>(schema:z.ZodType<T>,value:unknown):T{const result=schema.safeParse(value);if(!result.success)throw AppError.badRequest(result.error.issues[0]?.message??'Invalid request');return result.data;}
function query(req:Request){const s=z.object({from:bookkeepingDateSchema.optional(),to:bookkeepingDateSchema.optional(),limit:z.coerce.number().int().positive().optional(),offset:z.coerce.number().int().nonnegative().optional(),categoryId:z.string().uuid().optional(),status:z.string().optional(),type:z.string().optional()}).safeParse(req.query);if(!s.success)throw AppError.badRequest(s.error.issues[0]?.message??'Invalid query');return s.data;}
function actor(req:Request){const id=(req as Request&{user?:{id?:string}}).user?.id;if(!id)throw AppError.unauthorized('Authentication required');return id;}
function key(req:Request){const value=req.header('Idempotency-Key');if(!value)throw AppError.badRequest('Idempotency-Key header is required');return value;}
function endpoint(work:(req:Request)=>Promise<unknown>,status:HttpStatusCode=HttpStatus.OK){return async(req:Request,res:Response,next:NextFunction)=>{try{const data=camelCaseBookkeepingResponse(await work(req));sendSuccess(res,'Bookkeeping request completed',data,status);}catch(e){next(e);}};}
const id=(req:Request)=>parse(idSchema,req.params['id']);

export const overview=endpoint(req=>{const q=query(req);return service.overview(q.from,q.to);});
export const income=endpoint(req=>{const q=query(req);return service.listIncome(q.from,q.to,q.limit,q.offset);});
export const bookingIncome=endpoint(req=>{const q=query(req);return service.listBookingIncome(q.from,q.to,q.limit,q.offset);});
export const createIncome=endpoint(req=>service.createManualIncome(parse(manualIncomeSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const updateIncome=endpoint(req=>service.updateManualIncome(id(req),parse(manualIncomeUpdateSchema,req.body),actor(req)));
export const incomeDetail=endpoint(req=>service.getManualIncomeDetail(id(req)));
export const incomePayment=endpoint(req=>service.addManualIncomePayment(id(req),parse(incomePaymentSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const expenses=endpoint(req=>{const q=query(req);return service.listExpenses(q.from,q.to,q.categoryId,q.limit,q.offset);});
export const createExpense=endpoint(req=>service.createExpense(parse(expenseSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const updateExpense=endpoint(req=>service.updateExpense(id(req),parse(expenseUpdateSchema,req.body),actor(req)));
export const expenseDetail=endpoint(req=>service.getExpenseDetail(id(req)));
export const expensePayment=endpoint(req=>service.addExpensePayment(id(req),parse(expensePaymentSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const categories=endpoint(()=>service.listCategories());
export const createCategory=endpoint(req=>{const x=parse(z.object({name:z.string().trim().min(1).max(120)}).strict(),req.body);return service.createCategory(x.name,actor(req));},HttpStatus.CREATED);
export const updateCategory=endpoint(req=>service.updateCategory(id(req),parse(z.object({name:z.string().trim().min(1).max(120).optional(),isActive:z.boolean().optional()}).strict(),req.body),actor(req)));
export const vendors=endpoint(()=>service.listVendors());
export const createVendor=endpoint(req=>service.createVendor(parse(vendorSchema,req.body),actor(req)),HttpStatus.CREATED);
export const updateVendor=endpoint(req=>service.updateVendor(id(req),parse(updateSchema(vendorSchema),req.body),actor(req)));
export const vendorPayments=endpoint(req=>{const q=query(req);return service.vendorPaymentHistory(id(req),q.from,q.to);});
export const accounts=endpoint(()=>service.listAccounts());
export const createAccount=endpoint(req=>service.createAccount(parse(accountSchema,req.body),actor(req)),HttpStatus.CREATED);
export const updateAccount=endpoint(req=>service.updateAccount(id(req),parse(updateSchema(accountSchema),req.body),actor(req)));
export const transfers=endpoint(req=>service.createTransfer(parse(transferSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const budgets=endpoint(req=>{const q=query(req);return service.listBudgets(q.from,q.to);});
export const createBudget=endpoint(req=>service.createBudget(parse(budgetSchema,req.body),actor(req)),HttpStatus.CREATED);
export const updateBudget=endpoint(req=>service.updateBudget(id(req),parse(updateSchema(budgetSchema),req.body),actor(req)));
export const recurringBills=endpoint(()=>service.listRecurringBills());
export const createRecurringBill=endpoint(req=>service.createRecurringBill(parse(recurringBillSchema,req.body),actor(req)),HttpStatus.CREATED);
export const updateRecurringBill=endpoint(req=>service.updateRecurringBill(id(req),parse(updateSchema(recurringBillSchema),req.body),actor(req)));
export const generateBill=endpoint(req=>service.generateRecurringBillExpense(id(req),actor(req)),HttpStatus.CREATED);
export const refunds=endpoint(req=>{const q=query(req);return service.listRefunds(q.from,q.to,q.status);});
export const createRefund=endpoint(req=>service.createRefund(parse(refundSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const approveRefund=endpoint(req=>service.decideRefund(id(req),'approved',actor(req),parse(refundDecisionSchema,req.body??{}).reason));
export const rejectRefund=endpoint(req=>service.decideRefund(id(req),'rejected',actor(req),parse(refundRejectionSchema,req.body??{}).reason));
export const payRefund=endpoint(req=>service.payRefund(id(req),parse(refundPaymentSchema,req.body),actor(req),key(req)),HttpStatus.CREATED);
export const transactions=endpoint(req=>{const q=query(req);return service.listTransactions(q.from,q.to,q.type,q.limit,q.offset);});
export const report=endpoint(req=>{const q=query(req);const name=parse(z.enum(['profit-and-loss','income','expenses','monthly','yearly','income-by-service','expenses-by-category','payment-methods','refunds','outstanding-bookings','budget-performance','service-profitability']),req.params['name']);return service.report(name,q.from,q.to);});
export const activity=endpoint(req=>{const q=query(req);return service.listActivity(q.from,q.to,q.limit,q.offset);});
