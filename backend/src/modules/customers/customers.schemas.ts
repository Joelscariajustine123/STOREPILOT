import { z } from 'zod';
import { boolQuery, moneyAmount, positiveMoney } from '../../common/validation/decimal.js';
import { phoneSchema, gstinSchema, paymentMethodSchema } from '../suppliers/suppliers.schemas.js';

export const listCustomersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  active: boolQuery.optional(),
});

export const customerCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  phone: phoneSchema.nullish(),
  email: z.email().max(254).nullish(),
  gstin: gstinSchema.nullish(),
  address: z.string().trim().max(1000).nullish(),
  creditLimit: moneyAmount.default('0'),
});

export const customerUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    phone: phoneSchema.nullable().optional(),
    email: z.email().max(254).nullable().optional(),
    gstin: gstinSchema.nullable().optional(),
    address: z.string().trim().max(1000).nullable().optional(),
    creditLimit: moneyAmount.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Provide at least one field to update');

/** Money received from a customer against their outstanding balance. */
export const collectionSchema = z.object({
  amount: positiveMoney,
  method: paymentMethodSchema,
  reference: z.string().trim().max(120).nullish(),
});

export const ledgerQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});
