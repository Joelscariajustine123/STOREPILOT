import { Prisma, type StockMovementType } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';

/**
 * Earliest expiry first, batches with no expiry last, then the given tie-break key.
 * MySQL cannot sort NULLs last in the query, so the order is applied here.
 */
export function compareBatchesForSale(
  a: { expiryDate: Date | null; tieBreak: string },
  b: { expiryDate: Date | null; tieBreak: string },
): number {
  if (a.expiryDate && b.expiryDate) {
    const diff = a.expiryDate.getTime() - b.expiryDate.getTime();
    if (diff !== 0) return diff;
  } else if (a.expiryDate) {
    return -1;
  } else if (b.expiryDate) {
    return 1;
  }
  return a.tieBreak < b.tieBreak ? -1 : a.tieBreak > b.tieBreak ? 1 : 0;
}

export interface StockChange {
  branchId: string;
  productId: string;
  productSku: string;
  trackBatches: boolean;
  type: StockMovementType;
  /** Signed: positive adds stock, negative removes it. */
  quantityDelta: Prisma.Decimal;
  batchNumber?: string | null;
  expiryDate?: Date | null;
  note?: string | null;
  createdById?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
}

/**
 * The single place where a quantity changes. It must run inside a transaction.
 *
 * It locks the branch's inventory row (SELECT ... FOR UPDATE) before reading the quantity,
 * so concurrent changes to the same product and branch serialise. Batch quantities are
 * changed in the same transaction. Stock and batches can never go negative.
 */
export async function applyStockChange(
  tx: Prisma.TransactionClient,
  change: StockChange,
): Promise<{ movementId: string; quantity: Prisma.Decimal }> {
  const { branchId, productId, quantityDelta: delta } = change;

  const inventory = await tx.inventory.upsert({
    where: { branchId_productId: { branchId, productId } },
    create: { branchId, productId, quantity: 0 },
    update: {},
  });
  await tx.$queryRaw`SELECT id FROM Inventory WHERE id = ${inventory.id} FOR UPDATE`;
  const locked = await tx.inventory.findUniqueOrThrow({ where: { id: inventory.id } });

  let batchId: string | null = null;
  if (change.trackBatches && change.batchNumber) {
    const batchNumber = change.batchNumber;
    let batch = await tx.batch.findUnique({
      where: { branchId_productId_batchNumber: { branchId, productId, batchNumber } },
    });
    if (!batch) {
      if (delta.isNegative()) throw new AppError(409, 'INSUFFICIENT_BATCH_STOCK', `Batch ${batchNumber} has no stock`);
      batch = await tx.batch.create({
        data: { branchId, productId, batchNumber, expiryDate: change.expiryDate ?? null, quantity: 0 },
      });
    }
    const nextBatch = batch.quantity.plus(delta);
    if (nextBatch.isNegative()) {
      throw new AppError(409, 'INSUFFICIENT_BATCH_STOCK', `Batch ${batchNumber} does not have enough stock`);
    }
    await tx.batch.update({ where: { id: batch.id }, data: { quantity: nextBatch } });
    batchId = batch.id;
  }

  const next = locked.quantity.plus(delta);
  if (next.isNegative()) {
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Not enough stock of ${change.productSku} for this change`);
  }
  await tx.inventory.update({ where: { id: inventory.id }, data: { quantity: next } });

  const movement = await tx.stockMovement.create({
    data: {
      branchId,
      productId,
      batchId,
      type: change.type,
      quantityDelta: delta,
      note: change.note ?? null,
      createdById: change.createdById ?? null,
      referenceType: change.referenceType ?? null,
      referenceId: change.referenceId ?? null,
    },
  });
  return { movementId: movement.id, quantity: next };
}
