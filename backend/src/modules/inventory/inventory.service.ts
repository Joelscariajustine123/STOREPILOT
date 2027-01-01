import { Prisma, type StockMovementType } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import { resolveBranch, resolveBranchForRead } from '../../common/branch-scope.js';
import { applyStockChange } from './stock-ledger.js';
import type { z } from 'zod';
import type { AdjustmentInput, expiringQuery, movementsQuery, reorderLevelSchema, stockQuery } from './inventory.schemas.js';

/**
 * Stock on hand per branch, batch-level quantities and the movement ledger.
 *
 * Every change to a quantity runs inside a transaction that first locks the branch's
 * inventory row (SELECT ... FOR UPDATE). Two concurrent adjustments for the same
 * product and branch therefore serialise, and stock can never go negative.
 */
export class InventoryService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  /**
   * A branch-scoped user always works in their own branch. An unrestricted user must
   * name the branch. The branch must belong to the caller's business.
   */
  resolveBranch(actor: AuthPrincipal, requested?: string | null): Promise<string> {
    return resolveBranch(this.db, actor, requested);
  }

  resolveBranchForRead(actor: AuthPrincipal, requested?: string | null): Promise<string> {
    return resolveBranchForRead(this.db, actor, requested);
  }

  async listStock(actor: AuthPrincipal, query: z.infer<typeof stockQuery>) {
    const branchId = await this.resolveBranchForRead(actor, query.branchId);
    const productFilter: Prisma.ProductWhereInput = {
      businessId: actor.businessId,
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { sku: { contains: query.q } },
            ],
          }
        : {}),
    };

    let where: Prisma.InventoryWhereInput = { branchId, product: productFilter };
    if (query.lowStockOnly) {
      // Low stock compares two columns (quantity and reorder level), which Prisma cannot express.
      const rows = await this.db.$queryRaw<{ id: string }[]>`
        SELECT id FROM Inventory
        WHERE branchId = ${branchId} AND reorderLevel > 0 AND quantity <= reorderLevel`;
      where = { id: { in: rows.map((r) => r.id) }, product: productFilter };
    }

    const [rows, total] = await this.db.$transaction([
      this.db.inventory.findMany({
        where,
        include: { product: { select: { id: true, sku: true, name: true, unit: true, trackBatches: true } } },
        orderBy: { product: { name: 'asc' } },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.inventory.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });

    return {
      items: rows.map((row) => ({
        productId: row.productId,
        sku: row.product.sku,
        name: row.product.name,
        unit: row.product.unit,
        trackBatches: row.product.trackBatches,
        quantity: row.quantity.toFixed(3),
        reorderLevel: row.reorderLevel.toFixed(3),
        lowStock: row.reorderLevel.gt(0) && row.quantity.lte(row.reorderLevel),
      })),
      branchId,
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  async adjust(actor: AuthPrincipal, input: AdjustmentInput, ip?: string) {
    const branchId = await this.resolveBranch(actor, input.branchId);
    const product = await this.db.product.findFirst({
      where: { id: input.productId, businessId: actor.businessId },
      select: { id: true, sku: true, trackBatches: true },
    });
    if (!product) throw AppError.notFound('Product not found');

    if (product.trackBatches && !input.batchNumber) {
      throw AppError.badRequest('batchNumber is required for batch-tracked products');
    }
    if (!product.trackBatches && input.batchNumber) {
      throw AppError.badRequest('This product is not batch-tracked');
    }

    const delta = new Prisma.Decimal(input.quantityDelta);
    if (input.type === 'DAMAGE' && !delta.isNegative()) throw AppError.badRequest('Damage must reduce stock');
    if (input.type === 'OPENING' && !delta.isPositive()) throw AppError.badRequest('Opening stock must add stock');

    const expiry = input.expiryDate ? new Date(`${input.expiryDate}T00:00:00.000Z`) : null;

    const result = await this.db.$transaction((tx) =>
      applyStockChange(tx, {
        branchId,
        productId: product.id,
        productSku: product.sku,
        trackBatches: product.trackBatches,
        type: input.type as StockMovementType,
        quantityDelta: delta,
        batchNumber: input.batchNumber ?? null,
        expiryDate: expiry,
        note: input.note ?? null,
        createdById: actor.userId,
      }),
     { isolationLevel: 'ReadCommitted' });
    const quantityAfter = result.quantity;

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'inventory.adjust',
      entityType: 'StockMovement',
      entityId: result.movementId,
      after: {
        productId: product.id,
        branchId,
        type: input.type,
        quantityDelta: delta.toFixed(3),
        batchNumber: input.batchNumber ?? null,
        quantityAfter: quantityAfter.toFixed(3),
      },
      ipAddress: ip,
    });

    return {
      movementId: result.movementId,
      productId: product.id,
      branchId,
      type: input.type,
      quantityDelta: delta.toFixed(3),
      quantity: quantityAfter.toFixed(3),
    };
  }

  async setReorderLevel(actor: AuthPrincipal, input: z.infer<typeof reorderLevelSchema>, ip?: string) {
    const branchId = await this.resolveBranch(actor, input.branchId);
    const product = await this.db.product.findFirst({
      where: { id: input.productId, businessId: actor.businessId },
      select: { id: true },
    });
    if (!product) throw AppError.notFound('Product not found');

    const reorderLevel = new Prisma.Decimal(input.reorderLevel);
    const row = await this.db.inventory.upsert({
      where: { branchId_productId: { branchId, productId: product.id } },
      create: { branchId, productId: product.id, quantity: 0, reorderLevel },
      update: { reorderLevel },
    });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'inventory.reorder_level',
      entityType: 'Inventory',
      entityId: row.id,
      after: { productId: product.id, branchId, reorderLevel: reorderLevel.toFixed(3) },
      ipAddress: ip,
    });
    return { productId: product.id, branchId, reorderLevel: row.reorderLevel.toFixed(3) };
  }

  async listMovements(actor: AuthPrincipal, query: z.infer<typeof movementsQuery>) {
    const branchId = await this.resolveBranchForRead(actor, query.branchId);
    const where: Prisma.StockMovementWhereInput = {
      branchId,
      product: { businessId: actor.businessId },
      ...(query.productId ? { productId: query.productId } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.stockMovement.findMany({
        where,
        include: { product: { select: { sku: true, name: true } }, batch: { select: { batchNumber: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.stockMovement.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return {
      items: rows.map((m) => ({
        id: m.id,
        productId: m.productId,
        sku: m.product.sku,
        name: m.product.name,
        batchNumber: m.batch?.batchNumber ?? null,
        type: m.type,
        quantityDelta: m.quantityDelta.toFixed(3),
        note: m.note,
        createdAt: m.createdAt,
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Batches with stock left whose expiry falls within `days` (expired batches included). */
  async listExpiringBatches(actor: AuthPrincipal, query: z.infer<typeof expiringQuery>) {
    const branchId = await this.resolveBranchForRead(actor, query.branchId);
    const today = new Date();
    const cutoff = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + query.days));
    const rows = await this.db.batch.findMany({
      where: {
        branchId,
        quantity: { gt: 0 },
        expiryDate: { lte: cutoff },
        product: { businessId: actor.businessId },
      },
      include: { product: { select: { id: true, sku: true, name: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    return {
      branchId,
      items: rows.map((b) => ({
        batchId: b.id,
        productId: b.productId,
        sku: b.product.sku,
        name: b.product.name,
        batchNumber: b.batchNumber,
        expiryDate: b.expiryDate ? b.expiryDate.toISOString().slice(0, 10) : null,
        quantity: b.quantity.toFixed(3),
        expired: b.expiryDate ? b.expiryDate.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()) : false,
      })),
    };
  }
}
