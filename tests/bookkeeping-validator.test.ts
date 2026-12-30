import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bookkeepingDateSchema, budgetSchema, expensePaymentSchema, expenseSchema, expenseUpdateSchema, manualIncomeSchema, manualIncomeUpdateSchema, refundPaymentSchema,
  recurringBillSchema, transferSchema,
} from '../src/validators/bookkeeping.validator.js';
import { validateSettingValue } from '../src/controllers/settings.controller.js';
import { camelCaseBookkeepingResponse } from '../src/utils/bookkeeping-response.js';
import { databaseDateToISO, formatBookkeepingDate, toPostgresDate } from '../src/utils/bookkeeping-date.js';

test('bookkeeping monetary validation rejects non-positive, over-precision and overpaid records', () => {
  const base={customerName:'Customer',serviceCategory:'photography',description:'Offline shoot',totalAmount:200000,incomeDate:'2026-01-01'};
  assert.equal(manualIncomeSchema.safeParse({...base,amountReceived:40000,paymentMethod:'cash',financialAccountId:'00000000-0000-4000-8000-000000000001'}).success,true);
  assert.equal(manualIncomeSchema.safeParse({...base,totalAmount:0}).success,false);
  assert.equal(manualIncomeSchema.safeParse({...base,totalAmount:200000,amountReceived:200001}).success,false);
  assert.equal(expenseSchema.safeParse({categoryId:'00000000-0000-4000-8000-000000000001',description:'Rent',totalAmount:50000,amountPaid:51000,expenseDate:'2026-01-01'}).success,false);
  assert.equal(expensePaymentSchema.safeParse({amount:-2,paidOn:'2026-01-01',paymentMethod:'cash',financialAccountId:'00000000-0000-4000-8000-000000000001'}).success,false);
});

test('manual income and expense updates require at least one editable camelCase field', () => {
  assert.equal(manualIncomeUpdateSchema.safeParse({}).success,false);
  assert.equal(manualIncomeUpdateSchema.safeParse({totalAmount:150000,notes:'Updated'}).success,true);
  assert.equal(manualIncomeUpdateSchema.safeParse({amountReceived:500}).success,false);
  assert.equal(expenseUpdateSchema.safeParse({}).success,false);
  assert.equal(expenseUpdateSchema.safeParse({totalAmount:50000,dueDate:'2027-01-05',receiptUrl:null}).success,true);
  assert.equal(expenseUpdateSchema.safeParse({amountPaid:500}).success,false);
});

test('bookkeeping response serialization converts nested database fields recursively', () => {
  const response=camelCaseBookkeepingResponse({
    transaction_date:'2026-12-26',
    paid_on:'2026-12-26',
    income_date:new Date(2026,11,25),
    created_at:new Date('2026-12-25T10:15:00.000Z'),
    payment_records:[{financial_account_id:'account-1',payment_method:'cash'}],
    details:{actor_name:'Admin'},
  });
  assert.deepEqual(response,{
    transactionDate:'2026-12-26',
    paidOn:'2026-12-26',
    incomeDate:'2026-12-25',
    createdAt:new Date('2026-12-25T10:15:00.000Z'),
    paymentRecords:[{financialAccountId:'account-1',paymentMethod:'cash'}],
    details:{actorName:'Admin'},
  });
  assert.match(JSON.stringify(response),/"createdAt":"2026-12-25T10:15:00\.000Z"/);
});

test('bookkeeping date-only values accept YYYY-MM-DD and normalize safely for PostgreSQL', () => {
  assert.equal(bookkeepingDateSchema.parse('2026-12-25'),'2026-12-25');
  assert.equal(bookkeepingDateSchema.safeParse('25-12-2026').success,false);
  assert.equal(bookkeepingDateSchema.safeParse('2025-02-29').success,false);
  assert.equal(toPostgresDate('2024-02-29'),'2024-02-29');
  assert.equal(toPostgresDate('2024-02-30'),null);
  assert.equal(toPostgresDate('29-02-2024'),null);
  assert.equal(databaseDateToISO('2026-12-25'),'2026-12-25');
  assert.equal(formatBookkeepingDate('2026-12-25'),'2026-12-25');
});

test('bookkeeping date, budget, recurring and transfer schemas validate period rules', () => {
  const uuid='00000000-0000-4000-8000-000000000001';
  assert.equal(budgetSchema.safeParse({name:'Rent',categoryId:uuid,amount:100,startDate:'2026-02-01',endDate:'2026-01-01',periodType:'custom'}).success,false);
  assert.equal(recurringBillSchema.safeParse({name:'Rent',categoryId:uuid,amount:100,frequency:'monthly',nextDueDate:'2026-02-30',startDate:'2026-01-01'}).success,false);
  assert.equal(transferSchema.safeParse({fromAccountId:uuid,toAccountId:uuid,amount:50,transferDate:'2026-01-01'}).success,false);
  assert.equal(refundPaymentSchema.safeParse({amount:1,refundDate:'2026-01-01',paymentMethod:'bank_transfer',financialAccountId:uuid}).success,true);
});

test('bookkeeping admin settings reject invalid start dates and refund percentages', () => {
  assert.equal(validateSettingValue('bookkeeping_refund_percentage','20'),'20');
  assert.throws(()=>validateSettingValue('bookkeeping_refund_percentage','101'));
  assert.throws(()=>validateSettingValue('bookkeeping_refund_percentage','NaN'));
  assert.equal(validateSettingValue('bookkeeping_start_date','2026-12-25'),'2026-12-25');
  assert.throws(()=>validateSettingValue('bookkeeping_start_date','2026-02-30'));
});
