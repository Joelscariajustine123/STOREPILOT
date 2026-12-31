import { z } from 'zod';
import { gstRateAmount, moneyAmount, positiveMoney, positiveQuantity } from '../../common/validation/decimal.js';
import { isoDate } from '../../common/validation/dates.js';

export const purchaseLineSchema = z.object({
  productId: z.uuid(),
  quantity: positiveQuantity,
  unitCost: positiveMoney,
  discount: moneyAmount.default('0'),
  gstRate: gstRateAmount.default('0'),
  batchNumber: z.string().trim().min(1).max(64).nullish(),
  expiryDate: isoDate.nullish(),
});

export const purchaseCreateSchema = z.object({
  branchId: z.uuid().nullish(),
  supplierId: z.uuid(),
  invoiceNumber: z.string().trim().min(1).max(64),
  invoiceDate: isoDate,
  items: z.array(purchaseLineSchema).min(1, 'Add at least one item').max(200),
  clientUuid: z.uuid().nullish(),
});

export const listPurchasesQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  branchId: z.uuid().optional(),
  supplierId: z.uuid().optional(),
  status: z.enum(['ORDERED', 'RECEIVED', 'CANCELLED']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export type PurchaseCreateInput = z.infer<typeof purchaseCreateSchema>;
