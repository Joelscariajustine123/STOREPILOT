import { z } from 'zod';
import { moneyAmount, positiveMoney } from '../../common/validation/decimal.js';
import { isoDate, reportRange } from '../../common/validation/dates.js';

export const openRegisterSchema = z.object({
  branchId: z.uuid().nullish(),
  openingCash: moneyAmount.default('0'),
});

export const closeRegisterSchema = z.object({
  closingCash: moneyAmount,
});

export const listRegistersQuery = z.object({
  branchId: z.uuid().optional(),
  status: z.enum(['OPEN', 'CLOSED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const expenseCreateSchema = z.object({
  branchId: z.uuid().nullish(),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().max(255).nullish(),
  amount: positiveMoney,
  paidAt: isoDate,
});

export const listExpensesQuery = z
  .object({
    branchId: z.uuid().optional(),
    category: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .refine((q) => (q.from && q.to) || (!q.from && !q.to), 'Provide both from and to, or neither')
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: '"from" must be on or before "to"', path: ['from'] });

export const reportQuery = z.object({ branchId: z.uuid().optional() }).and(reportRange);
export const branchOnlyQuery = z.object({ branchId: z.uuid().optional() });
