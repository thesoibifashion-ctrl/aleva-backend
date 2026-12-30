import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import * as c from '../controllers/bookkeeping.controller.js';

const router=Router();
router.use(requireAuth,requireRole('admin','super_admin'));
router.get('/overview',c.overview);
router.get('/income',c.income);router.get('/income/bookings',c.bookingIncome);router.post('/income/manual',c.createIncome);router.patch('/income/manual/:id',c.updateIncome);router.get('/income/manual/:id',c.incomeDetail);router.post('/income/manual/:id/payments',c.incomePayment);
router.get('/expenses',c.expenses);router.post('/expenses',c.createExpense);router.patch('/expenses/:id',c.updateExpense);router.get('/expenses/:id',c.expenseDetail);router.post('/expenses/:id/payments',c.expensePayment);
router.get('/expense-categories',c.categories);router.post('/expense-categories',c.createCategory);router.patch('/expense-categories/:id',c.updateCategory);
router.get('/vendors',c.vendors);router.post('/vendors',c.createVendor);router.patch('/vendors/:id',c.updateVendor);router.get('/vendors/:id/payments',c.vendorPayments);
router.get('/accounts',c.accounts);router.post('/accounts',c.createAccount);router.patch('/accounts/:id',c.updateAccount);router.post('/transfers',c.transfers);
router.get('/budgets',c.budgets);router.post('/budgets',c.createBudget);router.patch('/budgets/:id',c.updateBudget);
router.get('/recurring-bills',c.recurringBills);router.post('/recurring-bills',c.createRecurringBill);router.patch('/recurring-bills/:id',c.updateRecurringBill);router.post('/recurring-bills/:id/generate',c.generateBill);
router.get('/refunds',c.refunds);router.post('/refunds',c.createRefund);router.post('/refunds/:id/approve',c.approveRefund);router.post('/refunds/:id/reject',c.rejectRefund);router.post('/refunds/:id/payments',c.payRefund);
router.get('/transactions',c.transactions);router.get('/reports/:name',c.report);router.get('/activity',c.activity);
export default router;
