import { z } from 'zod';
import { boolQuery, compareMoney, gstRateAmount, moneyAmount } from '../../common/validation/decimal.js';

const barcode = z.string().trim().regex(/^[A-Za-z0-9-]{3,64}$/, 'Barcode must be 3 to 64 letters, digits or dashes');

export const listProductsQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  brandId: z.uuid().optional(),
  active: boolQuery.optional(),
});

export const productCreateSchema = z
  .object({
    sku: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(200),
    description: z.string().trim().max(2000).nullish(),
    categoryId: z.uuid().nullish(),
    brandId: z.uuid().nullish(),
    hsnCode: z.string().trim().regex(/^\d{4,8}$/, 'HSN code must be 4 to 8 digits').nullish(),
    gstRate: gstRateAmount.default('0'),
    mrp: moneyAmount,
    sellingPrice: moneyAmount,
    purchasePrice: moneyAmount.default('0'),
    unit: z.string().trim().min(1).max(16).default('PCS'),
    trackBatches: z.boolean().default(false),
    barcodes: z.array(barcode).max(20).default([]),
  })
  .refine((value) => compareMoney(value.sellingPrice, value.mrp) <= 0, {
    message: 'Selling price cannot exceed MRP',
    path: ['sellingPrice'],
  });

export const productUpdateSchema = z
  .object({
    sku: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    categoryId: z.uuid().nullable().optional(),
    brandId: z.uuid().nullable().optional(),
    hsnCode: z.string().trim().regex(/^\d{4,8}$/, 'HSN code must be 4 to 8 digits').nullable().optional(),
    gstRate: gstRateAmount.optional(),
    mrp: moneyAmount.optional(),
    sellingPrice: moneyAmount.optional(),
    purchasePrice: moneyAmount.optional(),
    unit: z.string().trim().min(1).max(16).optional(),
    trackBatches: z.boolean().optional(),
    isActive: z.boolean().optional(),
    barcodes: z.array(barcode).max(20).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Provide at least one field to update');

export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  parentId: z.uuid().nullish(),
});

export const categoryUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    parentId: z.uuid().nullable().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), 'Provide at least one field to update');

export const brandCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

export type ProductCreateInput = z.infer<typeof productCreateSchema>;
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;
