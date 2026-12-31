import { z } from 'zod';
import { boolQuery, quantityAmount, signedQuantity } from '../../common/validation/decimal.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format')
  .refine((value) => {
    // Date.parse rolls over impossible days (02-30 becomes 03-02), so round-trip the value instead.
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date');

export const stockQuery = z.object({
  branchId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  lowStockOnly: boolQuery.optional(),
});

export const movementsQuery = z.object({
  branchId: z.uuid().optional(),
  productId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const expiringQuery = z.object({
  branchId: z.uuid().optional(),
  days: z.coerce.number().int().min(1).max(365).default(30),
});

/**
 * Manual stock change. Sales and purchases are posted by their own modules (Phases 5 and 7);
 * this endpoint covers opening stock, adjustments found on a stock count, and damage.
 */
export const adjustmentSchema = z.object({
  branchId: z.uuid().optional(),
  productId: z.uuid(),
  type: z.enum(['OPENING', 'ADJUSTMENT', 'DAMAGE']),
  quantityDelta: signedQuantity,
  batchNumber: z.string().trim().min(1).max(64).optional(),
  expiryDate: isoDate.optional(),
  note: z.string().trim().max(255).optional(),
});

export const reorderLevelSchema = z.object({
  branchId: z.uuid().optional(),
  productId: z.uuid(),
  reorderLevel: quantityAmount,
});

export type AdjustmentInput = z.infer<typeof adjustmentSchema>;
