import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { applyStockChange, compareBatchesForSale } from '../inventory/stock-ledger.js';
import type { TransferCreateInput, ListTransfersQuery } from './transfers.schemas.js';

/** One piece of a transfer: a quantity taken from one batch (or none for untracked products). */
interface Portion {
  quantity: Prisma.Decimal;
  batchNumber: string | null;
  expiryDate: Date | null;
}

/**
 * Moves stock from one branch to another. Both legs (TRANSFER_OUT at the source and TRANSFER_IN at
 * the destination) are posted in one transaction, so stock is never lost or duplicated.
 *
 * Rules:
 * - A branch account may only send stock out of its own branch.
 * - Both branches must be ACTIVE and belong to this business.
 * - Batch-tracked products leave the earliest-expiring batches first and arrive with the same batch number and expiry.
 * - A repeated request with the same clientUuid returns the original transfer and moves nothing.
 */
export class TransfersService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async create(actor: AuthPrincipal, input: TransferCreateInput): Promise<{ transfer: unknown; created: boolean }> {
    if (actor.branchId && input.fromBranchId !== actor.branchId) {
      throw AppError.forbidden('Stock can only be sent out of your own branch');
    }

    if (input.clientUuid) {
      const existing = await this.db.stockTransfer.findFirst({
        where: { businessId: actor.businessId, clientUuid: input.clientUuid },
      });
      if (existing) return { transfer: existing, created: false };
    }

    const [from, to] = await Promise.all([
      this.db.branch.findFirst({ where: { id: input.fromBranchId, businessId: actor.businessId } }),
      this.db.branch.findFirst({ where: { id: input.toBranchId, businessId: actor.businessId } }),
    ]);
    if (!from || !to) throw AppError.notFound('Branch not found');
    for (const branch of [from, to]) {
      if (branch.status !== 'ACTIVE') throw new AppError(409, 'BRANCH_INACTIVE', `Branch ${branch.code} is closed`);
    }

    const product = await this.db.product.findFirst({ where: { id: input.productId, businessId: actor.businessId } });
    if (!product) throw AppError.notFound('Product not found');

    const quantity = new Prisma.Decimal(input.quantity);
    const transferId = randomUUID();

    const transfer = await this.db.$transaction(async (tx) => {
      // Lock the stock rows of both branches in a fixed order so two opposite transfers cannot deadlock.
      const branchIds = [from.id, to.id].sort();
      for (const branchId of branchIds) {
        await tx.inventory.upsert({
          where: { branchId_productId: { branchId, productId: product.id } },
          create: { branchId, productId: product.id, quantity: 0 },
          update: {},
        });
        await tx.$queryRaw`SELECT id FROM Inventory WHERE branchId = ${branchId} AND productId = ${product.id} FOR UPDATE`;
      }

      const portions = await this.allocate(tx, from.id, product.id, product.trackBatches, quantity);

      for (const portion of portions) {
        const base = {
          productId: product.id,
          productSku: product.sku,
          trackBatches: product.trackBatches,
          batchNumber: portion.batchNumber,
          expiryDate: portion.expiryDate,
          note: input.note ?? null,
          createdById: actor.userId,
          referenceType: 'StockTransfer',
          referenceId: transferId,
        };
        await applyStockChange(tx, { ...base, branchId: from.id, type: 'TRANSFER_OUT', quantityDelta: portion.quantity.negated() });
        await applyStockChange(tx, { ...base, branchId: to.id, type: 'TRANSFER_IN', quantityDelta: portion.quantity });
      }

      return tx.stockTransfer.create({
        data: {
          id: transferId,
          businessId: actor.businessId,
          clientUuid: input.clientUuid ?? null,
          fromBranchId: from.id,
          toBranchId: to.id,
          productId: product.id,
          quantity,
          note: input.note ?? null,
          createdById: actor.userId,
        },
      });
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'stock_transfer.create',
      entityType: 'StockTransfer',
      entityId: transfer.id,
      after: { from: from.code, to: to.code, productId: product.id, quantity: quantity.toFixed(3) },
    });
    return { transfer, created: true };
  }

  /**
   * Splits [quantity] across the source's batches, earliest expiry first (no expiry last).
   * Throws INSUFFICIENT_STOCK before anything is changed when the branch cannot cover it.
   */
  private async allocate(
    tx: Prisma.TransactionClient,
    fromBranchId: string,
    productId: string,
    trackBatches: boolean,
    quantity: Prisma.Decimal,
  ): Promise<Portion[]> {
    if (!trackBatches) return [{ quantity, batchNumber: null, expiryDate: null }];

    const batches = (await tx.batch.findMany({
      where: { branchId: fromBranchId, productId, quantity: { gt: 0 } },
    })).sort((a, b) =>
      compareBatchesForSale(
        { expiryDate: a.expiryDate, tieBreak: a.batchNumber },
        { expiryDate: b.expiryDate, tieBreak: b.batchNumber },
      ),
    );
    const available = batches.reduce((sum, b) => sum.plus(b.quantity), new Prisma.Decimal(0));
    if (available.lessThan(quantity)) {
      throw new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough stock in this branch to send that quantity');
    }

    const portions: Portion[] = [];
    let remaining = quantity;
    for (const batch of batches) {
      if (remaining.lessThanOrEqualTo(0)) break;
      const take = Prisma.Decimal.min(batch.quantity, remaining);
      portions.push({ quantity: take, batchNumber: batch.batchNumber, expiryDate: batch.expiryDate });
      remaining = remaining.minus(take);
    }
    return portions;
  }

  async list(actor: AuthPrincipal, query: ListTransfersQuery) {
    const branchScope = actor.branchId
      ? { OR: [{ fromBranchId: actor.branchId }, { toBranchId: actor.branchId }] }
      : query.branchId
        ? { OR: [{ fromBranchId: query.branchId }, { toBranchId: query.branchId }] }
        : {};
    const where: Prisma.StockTransferWhereInput = { businessId: actor.businessId, ...branchScope };
    const [items, total] = await Promise.all([
      this.db.stockTransfer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { product: { select: { sku: true, name: true } }, fromBranch: { select: { code: true } }, toBranch: { select: { code: true } } },
      }),
      this.db.stockTransfer.count({ where }),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }
}

