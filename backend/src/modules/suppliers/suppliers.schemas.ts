import { z } from 'zod';
import { boolQuery, moneyAmount, positiveMoney } from '../../common/validation/decimal.js';

export const gstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Invalid GSTIN format');

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?\d{7,15}$/, 'Phone must be 7 to 15 digits, optionally starting with +');

export const paymentMethodSchema = z.enum(['CASH', 'UPI', 'CARD']);

export const listSuppliersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  active: boolQuery.optional(),
});

export const supplierCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  gstin: gstinSchema.nullish(),
  phone: phoneSchema.nullish(),
  email: z.email().max(254).nullish(),
  address: z.string().trim().max(1000).nullish(),
  openingBalance: moneyAmount.default('0'),
});

export const supplierUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    gstin: gstinSchema.nullable().optional(),
    phone: phoneSchema.nullable().optional(),
    email: z.email().max(254).nullable().optional(),
    address: z.string().trim().max(1000).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Provide at least one field to update');

/** A payment to a supplier, either against one invoice or on account. */
export const supplierPaymentSchema = z.object({
  amount: positiveMoney,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).nullish(),
  purchaseId: z.uuid().nullish(),
});
