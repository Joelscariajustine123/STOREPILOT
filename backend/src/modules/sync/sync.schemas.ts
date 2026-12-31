import { z } from 'zod';
import { gstRateAmount, moneyAmount, positiveMoney, positiveQuantity, signedQuantity } from '../../common/validation/decimal.js';
import { isoDate } from '../../common/validation/dates.js';

export const ENTITY_TYPES = ['sale', 'stock_adjustment'] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

/** Money that may be negative (round-off). */
const signedMoney = z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/, 'Use a decimal amount with up to two places');

export const saleSyncPayload = z.object({
  clientUuid: z.uuid(),
  billNumber: z.string().trim().min(1).max(40),
  branchId: z.uuid(),
  cashierId: z.uuid(),
  customerId: z.uuid().nullish(),
  deviceId: z.string().trim().min(1).max(64),
  createdAt: z.iso.datetime(),
  subtotal: moneyAmount,
  discountTotal: moneyAmount,
  taxTotal: moneyAmount,
  roundOff: signedMoney,
  grandTotal: moneyAmount,
  lines: z
    .array(
      z.object({
        productId: z.uuid(),
        quantity: positiveQuantity,
        unitPrice: moneyAmount,
        discount: moneyAmount,
        gstRate: gstRateAmount,
        taxAmount: moneyAmount,
        lineTotal: moneyAmount,
      }),
    )
    .min(1)
    .max(200),
  payments: z
    .array(
      z.object({
        method: z.enum(['CASH', 'UPI', 'CARD', 'CREDIT']),
        amount: positiveMoney,
        reference: z.string().trim().max(120).nullish(),
      }),
    )
    .min(1)
    .max(10),
});
export type SaleSyncPayload = z.infer<typeof saleSyncPayload>;

export const stockSyncPayload = z.object({
  clientUuid: z.uuid(),
  productId: z.uuid(),
  branchId: z.uuid(),
  type: z.enum(['OPENING', 'ADJUSTMENT', 'DAMAGE']),
  quantityDelta: signedQuantity,
  batchNumber: z.string().trim().min(1).max(64).nullish(),
  expiryDate: isoDate.nullish(),
  note: z.string().trim().max(255).nullish(),
  createdAt: z.iso.datetime(),
});
export type StockSyncPayload = z.infer<typeof stockSyncPayload>;

export const pushBody = z.object({
  deviceId: z.string().trim().min(1).max(64),
  entries: z
    .array(
      z.object({
        clientUuid: z.uuid(),
        entityType: z.enum(ENTITY_TYPES),
        payload: z.record(z.string(), z.unknown()),
      }),
    )
    .min(1)
    .max(100),
});

export const recordsQuery = z.object({
  status: z.enum(['PENDING', 'SYNCED', 'FAILED', 'REQUIRES_REVIEW']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** Cursor pulls: rows updated after the cursor, oldest first. Cursor is "<ISO time>|<id>". */
export const pullQuery = z.object({
  cursor: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\|[0-9a-f-]{36}$/)
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
