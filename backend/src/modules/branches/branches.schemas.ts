import { z } from 'zod';
import { phoneSchema } from '../suppliers/suppliers.schemas.js';

export const branchCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9-]{0,31}$/, 'Code uses letters, digits and hyphens (max 32)');

export const branchCreateSchema = z.object({
  code: branchCodeSchema,
  name: z.string().trim().min(1).max(160),
  address: z.string().trim().max(500).nullish(),
  phone: phoneSchema.nullish(),
});

export const branchUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(160).optional(),
    address: z.string().trim().max(500).nullish(),
    phone: phoneSchema.nullish(),
    status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export type BranchCreateInput = z.infer<typeof branchCreateSchema>;
export type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;
