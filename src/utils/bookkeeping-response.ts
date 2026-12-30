import { formatBookkeepingDate } from './bookkeeping-date.js';

const dateOnlyFields = new Set([
  'date', 'from', 'to', 'bookkeepingStartDate', 'incomeDate', 'paidOn', 'expenseDate',
  'dueDate', 'transferDate', 'startDate', 'endDate', 'nextDueDate', 'refundDate',
  'transactionDate', 'month',
]);

/** Recursively converts database-derived response keys to camelCase. */
export function camelCaseBookkeepingResponse(value: unknown, fieldName?: string): unknown {
  if (dateOnlyFields.has(fieldName ?? '') && (value instanceof Date || typeof value === 'string')) {
    return formatBookkeepingDate(value);
  }
  if (Array.isArray(value)) return value.map((item) => camelCaseBookkeepingResponse(item));
  if (value instanceof Date || value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [
      key.replace(/_([a-z0-9])/g, (_match, character: string) => character.toUpperCase()),
      camelCaseBookkeepingResponse(
        nestedValue,
        key.replace(/_([a-z0-9])/g, (_match, character: string) => character.toUpperCase()),
      ),
    ]),
  );
}
