import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { resolveBranch } from '../../common/branch-scope.js';
import { purchaseLine, sumDecimals } from '../../common/money/invoice-math.js';
import { toDateOnly } from '../../common/validation/dates.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import { applyStockChange } from '../inventory/stock-ledger.js';
import type { listPurchasesQuery, purchaseCreateSchema } from './purchases.schemas.js';

type PurchaseWithItems = Prisma.PurchaseGetPayload<{ include: { items: true } }>;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/**
 * Supplier purchases (invoices). An order is ORDERED until its goods are received.
 * Receiving posts stock (with batches and expiry) and makes the invoice payable, in one transaction.
 * A received purchase cannot be cancelled here; reversing it needs a purchase return (later phase).
 */
export class PurchasesService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async create(actor: AuthPrincipal, input: z.infer<typeof purchaseCreateSchema>, ip?: string) {
    const branchId = await resolveBranch(this.db, actor, input.branchId);
    const supplier = await this.db.supplier.findFirst({
      where: { id: input.supplierId, businessId: actor.businessId },
      select: { id: true, isActive: true },
    });
    if (!supplier) throw AppError.notFound('Supplier not found');
    if (!supplier.isActive) throw AppError.conflict('This supplier is inactive');

    if (input.clientUuid) {
      const existing = await this.db.purchase.findUnique({ where: { clientUuid: input.clientUuid } });
      if (existing) return this.get(actor, existing.id);
    }

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await this.db.product.findMany({
      where: { id: { in: productIds }, businessId: actor.businessId },
      select: { id: true, trackBatches: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    for (const item of input.items) {
      const product = byId.get(item.productId);
      if (!product) throw AppError.badRequest(`Unknown product ${item.productId}`);
      if (product.trackBatches && !item.batchNumber) {
        throw AppError.badRequest('Batch number is required for batch-tracked products', { productId: item.productId });
      }
    }

    const lines = input.items.map((item) => ({ item, amounts: purchaseLine(item) }));
    const subtotal = sumDecimals(lines.map((l) => l.amounts.gross));
    const discountTotal = sumDecimals(lines.map((l) => l.amounts.discount));
    const taxTotal = sumDecimals(lines.map((l) => l.amounts.taxAmount));
    const grandTotal = sumDecimals(lines.map((l) => l.amounts.lineTotal));

    try {
      const created = await this.db.purchase.create({
        data: {
          businessId: actor.businessId,
          branchId,
          supplierId: input.supplierId,
          invoiceNumber: input.invoiceNumber,
          invoiceDate: toDateOnly(input.invoiceDate),
          status: 'ORDERED',
          subtotal,
          discountTotal,
          taxTotal,
          grandTotal,
          clientUuid: input.clientUuid ?? null,
          createdById: actor.userId,
          items: {
            create: lines.map(({ item, amounts }) => ({
              productId: item.productId,
              batchNumber: item.batchNumber ?? null,
              expiryDate: item.expiryDate ? toDateOnly(item.expiryDate) : null,
              quantity: item.quantity,
              unitCost: item.unitCost,
              discount: amounts.discount,
              gstRate: item.gstRate,
              taxAmount: amounts.taxAmount,
              lineTotal: amounts.lineTotal,
            })),
          },
        },
      });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'purchase.create',
        entityType: 'Purchase',
        entityId: created.id,
        after: { supplierId: input.supplierId, invoiceNumber: input.invoiceNumber, grandTotal: grandTotal.toFixed(2) },
        ipAddress: ip,
      });
      return this.get(actor, created.id);
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('This supplier already has an invoice with this number');
      throw err;
    }
  }

  async list(actor: AuthPrincipal, query: z.infer<typeof listPurchasesQuery>) {
    const scopedBranch = actor.branchId ?? query.branchId ?? undefined;
    const where: Prisma.PurchaseWhereInput = {
      businessId: actor.businessId,
      ...(scopedBranch ? { branchId: scopedBranch } : {}),
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.from || query.to
        ? {
            invoiceDate: {
              ...(query.from ? { gte: toDateOnly(query.from) } : {}),
              ...(query.to ? { lte: toDateOnly(query.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.purchase.findMany({
        where,
        orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: purchaseSummarySelect,
      }),
      this.db.purchase.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return { items: rows.map(toSummary), page: query.page, pageSize: query.pageSize, total };
  }

  async get(actor: AuthPrincipal, id: string) {
    const purchase = await this.db.purchase.findFirst({
      where: { id, businessId: actor.businessId },
      include: { items: { orderBy: { id: 'asc' } } },
    });
    if (!purchase || (actor.branchId && purchase.branchId !== actor.branchId)) {
      throw AppError.notFound('Purchase not found');
    }
    return toDetail(purchase);
  }

  /** ORDERED -> RECEIVED. Posts stock for every line and makes the invoice payable. */
  async receive(actor: AuthPrincipal, id: string, ip?: string) {
    const outcome = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Purchase WHERE id = ${id} FOR UPDATE`;
      const purchase = await tx.purchase.findFirst({
        where: { id, businessId: actor.businessId },
        include: { items: true },
      });
      if (!purchase || (actor.branchId && purchase.branchId !== actor.branchId)) {
        throw AppError.notFound('Purchase not found');
      }
      if (purchase.status !== 'ORDERED') throw AppError.conflict(`Purchase is ${purchase.status.toLowerCase()} and cannot be received`);

      const products = await tx.product.findMany({
        where: { id: { in: purchase.items.map((i) => i.productId) } },
        select: { id: true, sku: true, trackBatches: true },
      });
      const byId = new Map(products.map((p) => [p.id, p]));

      for (const item of purchase.items) {
        const product = byId.get(item.productId);
        if (!product) throw AppError.badRequest('Product no longer exists');
        await applyStockChange(tx, {
          branchId: purchase.branchId,
          productId: product.id,
          productSku: product.sku,
          trackBatches: product.trackBatches,
          type: 'PURCHASE',
          quantityDelta: item.quantity,
          batchNumber: item.batchNumber,
          expiryDate: item.expiryDate,
          createdById: actor.userId,
          referenceType: 'Purchase',
          referenceId: purchase.id,
        });
      }

      return tx.purchase.update({
        where: { id: purchase.id },
        data: { status: 'RECEIVED' },
        include: { items: { orderBy: { id: 'asc' } } },
      });
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'purchase.receive',
      entityType: 'Purchase',
      entityId: id,
      after: { status: 'RECEIVED', grandTotal: outcome.grandTotal.toFixed(2) },
      ipAddress: ip,
    });
    return toDetail(outcome);
  }

  /** ORDERED -> CANCELLED. Received purchases cannot be cancelled. */
  async cancel(actor: AuthPrincipal, id: string, ip?: string) {
    const outcome = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Purchase WHERE id = ${id} FOR UPDATE`;
      const purchase = await tx.purchase.findFirst({ where: { id, businessId: actor.businessId } });
      if (!purchase || (actor.branchId && purchase.branchId !== actor.branchId)) {
        throw AppError.notFound('Purchase not found');
      }
      if (purchase.status !== 'ORDERED') throw AppError.conflict(`Purchase is ${purchase.status.toLowerCase()} and cannot be cancelled`);
      return tx.purchase.update({ where: { id }, data: { status: 'CANCELLED' } });
    }, { isolationLevel: 'ReadCommitted' });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'purchase.cancel',
      entityType: 'Purchase',
      entityId: id,
      after: { status: outcome.status },
      ipAddress: ip,
    });
    return { id, status: outcome.status };
  }
}

const purchaseSummarySelect = {
  id: true,
  branchId: true,
  supplierId: true,
  invoiceNumber: true,
  invoiceDate: true,
  status: true,
  grandTotal: true,
  paidAmount: true,
} satisfies Prisma.PurchaseSelect;

function toSummary(p: Prisma.PurchaseGetPayload<{ select: typeof purchaseSummarySelect }>) {
  return {
    id: p.id,
    branchId: p.branchId,
    supplierId: p.supplierId,
    invoiceNumber: p.invoiceNumber,
    invoiceDate: p.invoiceDate.toISOString().slice(0, 10),
    status: p.status,
    grandTotal: p.grandTotal.toFixed(2),
    paidAmount: p.paidAmount.toFixed(2),
    due: p.grandTotal.minus(p.paidAmount).toFixed(2),
  };
}

function toDetail(p: PurchaseWithItems) {
  return {
    ...toSummary(p),
    subtotal: p.subtotal.toFixed(2),
    discountTotal: p.discountTotal.toFixed(2),
    taxTotal: p.taxTotal.toFixed(2),
    items: p.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      batchNumber: i.batchNumber,
      expiryDate: i.expiryDate ? i.expiryDate.toISOString().slice(0, 10) : null,
      quantity: i.quantity.toFixed(3),
      unitCost: i.unitCost.toFixed(2),
      discount: i.discount.toFixed(2),
      gstRate: i.gstRate.toFixed(2),
      taxAmount: i.taxAmount.toFixed(2),
      lineTotal: i.lineTotal.toFixed(2),
    })),
  };
}
