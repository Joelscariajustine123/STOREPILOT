import { z } from 'zod';
import { positiveQuantity } from '../../common/validation/decimal.js';

export const transferCreateSchema = z
  .object({
    clientUuid: z.uuid().optional(),
    fromBranchId: z.uuid(),
    toBranchId: z.uuid(),
    productId: z.uuid(),
    quantity: positiveQuantity,
    note: z.string().trim().max(255).nullish(),
  })
  .refine((v) => v.fromBranchId !== v.toBranchId, { message: 'Choose two different branches', path: ['toBranchId'] });

export const listTransfersQuery = z.object({
  branchId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type TransferCreateInput = z.infer<typeof transferCreateSchema>;
export type ListTransfersQuery = z.infer<typeof listTransfersQuery>;
