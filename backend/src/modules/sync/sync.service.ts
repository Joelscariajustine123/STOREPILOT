import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { purchaseLine, sumDecimals, toPaise } from '../../common/money/invoice-math.js';
import { toDateOnly } from '../../common/validation/dates.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { compareBatchesForSale, applyStockChange } from '../inventory/stock-ledger.js';
import {
  saleSyncPayload,
  stockSyncPayload,
  type EntityType,
  type SaleSyncPayload,
  type StockSyncPayload,
} from './sync.schemas.js';

const D = Prisma.Decimal;

export type EntryStatus = 'SYNCED' | 'PENDING' | 'FAILED' | 'REQUIRES_REVIEW';

/** A record being applied right now is reported to the till as pending. */
function toEntryStatus(status: string): EntryStatus {
  return status === 'PROCESSING' ? 'PENDING' : (status as EntryStatus);
}

export interface EntryResult {
  clientUuid: string;
  status: EntryStatus;
  error?: string;
}

interface PushEntry {
  clientUuid: string;
  entityType: EntityType;
  payload: Record<string, unknown>;
}

function isSyncRecordClaimConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  const target = JSON.stringify(err.meta?.['target'] ?? '');
  return target.includes('businessId') && target.includes('clientUuid');
}

/**
 * Offline sync. The till sends queued sales and stock changes; each is applied at most once.
 *
 * Idempotency: the business change and its SyncRecord are written in one transaction. The unique
 * (businessId, clientUuid) index makes a duplicate push fail to claim, so it returns the stored result.
 *
 * Outcomes:
 *  - SYNCED: applied (or already applied).
 *  - REQUIRES_REVIEW: a business rule refused it (stock short, credit over limit, bad totals). Nothing is
 *    applied. An owner can retry after fixing the cause, or dismiss it.
 *  - FAILED: not permitted, or the entity type is unknown. Dismissed records are also FAILED.
 *  - PENDING: a transient server error. The till should send it again.
 */
export class SyncService {
  constructor(private readonly db: Database) {}

  async push(actor: AuthPrincipal, deviceId: string, entries: PushEntry[]): Promise<EntryResult[]> {
    const results: EntryResult[] = [];
    for (const entry of entries) {
      results.push(await this.processEntry(actor, deviceId, entry));
    }
    return results;
  }

  private async processEntry(actor: AuthPrincipal, deviceId: string, entry: PushEntry): Promise<EntryResult> {
    const existing = await this.db.syncRecord.findUnique({
      where: { businessId_clientUuid: { businessId: actor.businessId, clientUuid: entry.clientUuid } },
    });
    // Already applied, or waiting for an owner: return the stored outcome without applying again.
    if (existing && existing.status !== 'PENDING') {
      return { clientUuid: entry.clientUuid, status: toEntryStatus(existing.status), error: existing.lastError ?? undefined };
    }
    return this.attempt(actor, deviceId, entry.entityType, entry.clientUuid, entry.payload, false);
  }

  /** Validates and applies one entry; records the outcome. Used by push and by owner retry. */
  private async attempt(
    actor: AuthPrincipal,
    deviceId: string,
    entityType: EntityType,
    clientUuid: string,
    rawPayload: Record<string, unknown>,
    byRetry: boolean,
  ): Promise<EntryResult> {
    const parsed = parsePayload(entityType, rawPayload);
    if (!parsed.ok) {
      await this.record(actor, deviceId, entityType, clientUuid, rawPayload, 'REQUIRES_REVIEW', parsed.error);
      return { clientUuid, status: 'REQUIRES_REVIEW', error: parsed.error };
    }

    try {
      await this.db.$transaction(async (tx) => {
        // Claim: creates the record, or moves an earlier REQUIRES_REVIEW/PENDING record to SYNCED.
        // Both happen inside the transaction, so a failed apply leaves the previous status in place.
        await tx.syncRecord.upsert({
          where: { businessId_clientUuid: { businessId: actor.businessId, clientUuid } },
          create: {
            businessId: actor.businessId,
            branchId: parsed.branchId,
            deviceId,
            clientUuid,
            entityType,
            status: 'SYNCED',
            attempts: 1,
            payload: rawPayload as Prisma.InputJsonValue,
            processedAt: new Date(),
          },
          update: {
            status: 'SYNCED',
            attempts: { increment: 1 },
            lastError: null,
            processedAt: new Date(),
          },
        });
        if (entityType === 'sale') {
          await applySale(tx, actor, parsed.data as SaleSyncPayload, byRetry);
        } else {
          await applyStock(tx, actor, parsed.data as StockSyncPayload);
        }
      }, { isolationLevel: 'ReadCommitted' });
      return { clientUuid, status: 'SYNCED' };
    } catch (err) {
      if (isSyncRecordClaimConflict(err)) {
        const stored = await this.db.syncRecord.findUniqueOrThrow({
          where: { businessId_clientUuid: { businessId: actor.businessId, clientUuid } },
        });
        return { clientUuid, status: toEntryStatus(stored.status), error: stored.lastError ?? undefined };
      }
      if (err instanceof AppError) {
        const status: EntryStatus = err.statusCode === 403 ? 'FAILED' : 'REQUIRES_REVIEW';
        await this.record(actor, deviceId, entityType, clientUuid, rawPayload, status, err.message, parsed.branchId);
        return { clientUuid, status, error: err.message };
      }
      // Unknown failure: keep it pending so the till sends it again.
      const message = 'Server error, will retry';
      await this.record(actor, deviceId, entityType, clientUuid, rawPayload, 'PENDING', message, parsed.branchId);
      return { clientUuid, status: 'PENDING', error: message };
    }
  }

  /** Owner action: re-applies a record that needs review. */
  async retry(actor: AuthPrincipal, id: string): Promise<EntryResult> {
    const record = await this.requireRecord(actor, id);
    if (record.status !== 'REQUIRES_REVIEW') throw AppError.conflict('Only records that need review can be retried');
    const type = record.entityType as EntityType;
    return this.attempt(actor, record.deviceId, type, record.clientUuid, record.payload as Record<string, unknown>, true);
  }

  /** Owner action: stops a record that needs review from being applied. */
  async dismiss(actor: AuthPrincipal, id: string, reason: string) {
    const record = await this.requireRecord(actor, id);
    if (record.status !== 'REQUIRES_REVIEW') throw AppError.conflict('Only records that need review can be dismissed');
    const updated = await this.db.syncRecord.update({
      where: { id },
      data: { status: 'FAILED', lastError: `Dismissed: ${reason}`, processedAt: new Date() },
    });
    return toRecordView(updated);
  }

  async listRecords(actor: AuthPrincipal, query: { status?: string; page: number; pageSize: number }) {
    const where: Prisma.SyncRecordWhereInput = {
      businessId: actor.businessId,
      ...(query.status ? { status: query.status as 'PENDING' | 'SYNCED' | 'FAILED' | 'REQUIRES_REVIEW' } : {}),
      ...(actor.branchId ? { branchId: actor.branchId } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.syncRecord.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.syncRecord.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return { items: rows.map(toRecordView), page: query.page, pageSize: query.pageSize, total };
  }

  private async requireRecord(actor: AuthPrincipal, id: string) {
    const record = await this.db.syncRecord.findFirst({ where: { id, businessId: actor.businessId } });
    if (!record || (actor.branchId && record.branchId !== actor.branchId)) throw AppError.notFound('Sync record not found');
    return record;
  }

  private async record(
    actor: AuthPrincipal,
    deviceId: string,
    entityType: string,
    clientUuid: string,
    payload: Record<string, unknown>,
    status: 'PENDING' | 'FAILED' | 'REQUIRES_REVIEW',
    message: string,
    branchId?: string,
  ): Promise<void> {
    const resolvedBranch = branchId ?? actor.branchId ?? (await this.anyBranchId(actor.businessId));
    await this.db.syncRecord.upsert({
      where: { businessId_clientUuid: { businessId: actor.businessId, clientUuid } },
      create: {
        businessId: actor.businessId,
        branchId: resolvedBranch,
        deviceId,
        clientUuid,
        entityType,
        status,
        attempts: 1,
        lastError: message,
        payload: payload as Prisma.InputJsonValue,
      },
      update: {
        status,
        attempts: { increment: 1 },
        lastError: message,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  }

  private async anyBranchId(businessId: string): Promise<string> {
    const branch = await this.db.branch.findFirstOrThrow({ where: { businessId }, select: { id: true }, orderBy: { code: 'asc' } });
    return branch.id;
  }

  // ---- pulls -------------------------------------------------------------

  /** Products changed since the cursor, with barcodes, category and brand names and stock per branch. */
  async pullProducts(actor: AuthPrincipal, cursor: string | undefined, limit: number) {
    const page = await keysetPage(cursor, limit, (where) =>
      this.db.product.findMany({
        where: { businessId: actor.businessId, ...where },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: {
          barcodes: { select: { code: true } },
          category: { select: { name: true } },
          brand: { select: { name: true } },
          prices: { orderBy: { effectiveFrom: 'desc' }, take: 1, select: { mrp: true } },
          inventory: {
            where: { branch: { businessId: actor.businessId } },
            select: { branchId: true, quantity: true, reorderLevel: true },
          },
        },
      }),
    );
    return {
      items: page.rows.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        categoryName: p.category?.name ?? null,
        brandName: p.brand?.name ?? null,
        hsnCode: p.hsnCode,
        gstRate: p.gstRate.toFixed(2),
        mrp: (p.prices[0]?.mrp ?? p.sellingPrice).toFixed(2),
        sellingPrice: p.sellingPrice.toFixed(2),
        unit: p.unit,
        trackBatches: p.trackBatches,
        isActive: p.isActive,
        barcodes: p.barcodes.map((b) => b.code),
        stock: p.inventory.map((i) => ({
          branchId: i.branchId,
          quantity: i.quantity.toFixed(3),
          reorderLevel: i.reorderLevel.toFixed(3),
        })),
        updatedAt: p.updatedAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  /** Customers changed since the cursor, with outstanding balance from the newest ledger row. */
  async pullCustomers(actor: AuthPrincipal, cursor: string | undefined, limit: number) {
    const page = await keysetPage(cursor, limit, (where) =>
      this.db.customer.findMany({
        where: { businessId: actor.businessId, ...where },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
      }),
    );
    const ids = page.rows.map((c) => c.id);
    const latest = ids.length
      ? await this.db.customerLedger.findMany({
          where: { customerId: { in: ids } },
          orderBy: [{ customerId: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
          distinct: ['customerId'],
          select: { customerId: true, balanceAfter: true },
        })
      : [];
    const balance = new Map(latest.map((l) => [l.customerId, l.balanceAfter]));
    return {
      items: page.rows.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        creditLimit: c.creditLimit.toFixed(2),
        outstanding: (balance.get(c.id) ?? new D(0)).toFixed(2),
        isActive: c.isActive,
        updatedAt: c.updatedAt.toISOString(),
      })),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }
}

// ---- helpers ----------------------------------------------------------------

type Row = { id: string; updatedAt: Date };

/** Keyset paging on (updatedAt, id) so rows sharing a timestamp are never skipped or repeated. */
async function keysetPage<T extends Row>(
  cursor: string | undefined,
  limit: number,
  fetch: (where: Prisma.ProductWhereInput & Prisma.CustomerWhereInput) => Promise<T[]>,
): Promise<{ rows: T[]; nextCursor: string | null; hasMore: boolean }> {
  let where: Record<string, unknown> = {};
  if (cursor) {
    const [iso, id] = cursor.split('|') as [string, string];
    const t = new Date(iso);
    where = {
      OR: [{ updatedAt: { gt: t } }, { updatedAt: t, id: { gt: id } }],
    };
  }
  const found = await fetch(where as Prisma.ProductWhereInput & Prisma.CustomerWhereInput);
  const hasMore = found.length > limit;
  const rows = hasMore ? found.slice(0, limit) : found;
  const last = rows[rows.length - 1];
  return {
    rows,
    hasMore,
    nextCursor: last ? `${last.updatedAt.toISOString()}|${last.id}` : (cursor ?? null),
  };
}

type ParseResult<T> = { ok: true; data: T; branchId: string } | { ok: false; error: string };

function parsePayload(entityType: EntityType, raw: Record<string, unknown>): ParseResult<SaleSyncPayload | StockSyncPayload> {
  const schema: z.ZodType<SaleSyncPayload | StockSyncPayload> =
    entityType === 'sale' ? (saleSyncPayload as z.ZodType<SaleSyncPayload>) : (stockSyncPayload as z.ZodType<StockSyncPayload>);
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    return { ok: false, error: `Invalid ${entityType} payload: ${first?.path.join('.') ?? ''} ${first?.message ?? ''}`.trim() };
  }
  return { ok: true, data: result.data, branchId: result.data.branchId };
}

function assertBranch(actor: AuthPrincipal, branchId: string): void {
  if (actor.branchId && actor.branchId !== branchId) throw AppError.forbidden();
}

async function requireBranch(tx: Prisma.TransactionClient, businessId: string, branchId: string): Promise<void> {
  const branch = await tx.branch.findFirst({ where: { id: branchId, businessId }, select: { id: true } });
  if (!branch) throw AppError.badRequest('Unknown branch');
}

async function requireProducts(tx: Prisma.TransactionClient, businessId: string, ids: string[]) {
  const products = await tx.product.findMany({
    where: { businessId, id: { in: [...new Set(ids)] } },
    select: { id: true, sku: true, trackBatches: true },
  });
  if (products.length !== new Set(ids).size) throw AppError.badRequest('Unknown product in payload');
  return new Map(products.map((p) => [p.id, p]));
}

async function applyStock(tx: Prisma.TransactionClient, actor: AuthPrincipal, p: StockSyncPayload): Promise<void> {
  if (!actor.permissions.has('inventory:adjust')) throw AppError.forbidden();
  assertBranch(actor, p.branchId);
  await requireBranch(tx, actor.businessId, p.branchId);
  const product = (await requireProducts(tx, actor.businessId, [p.productId])).get(p.productId)!;
  const delta = new D(p.quantityDelta);

  if (p.type === 'DAMAGE' && !delta.isNegative()) throw AppError.badRequest('Damage must reduce stock');
  if (p.type === 'OPENING' && !delta.gt(0)) throw AppError.badRequest('Opening stock must add stock');
  if (product.trackBatches && !p.batchNumber) throw AppError.badRequest('Batch number is required for this product');
  if (!product.trackBatches && p.batchNumber) throw AppError.badRequest('This product is not batch-tracked');

  await applyStockChange(tx, {
    branchId: p.branchId,
    productId: product.id,
    productSku: product.sku,
    trackBatches: product.trackBatches,
    type: p.type,
    quantityDelta: delta,
    batchNumber: p.batchNumber ?? null,
    expiryDate: p.expiryDate ? toDateOnly(p.expiryDate) : null,
    note: p.note ?? null,
    createdById: actor.userId,
  });
}

/**
 * Applies a sale: stock out (FIFO by expiry for batch-tracked products), the sale with its payments,
 * and a credit ledger entry for any credit tender. Totals are checked against the payments and taxes.
 */
async function applySale(
  tx: Prisma.TransactionClient,
  actor: AuthPrincipal,
  s: SaleSyncPayload,
  byRetry: boolean,
): Promise<void> {
  if (!actor.permissions.has('billing:create')) throw AppError.forbidden();
  assertBranch(actor, s.branchId);
  // A till may only send its own cashier's sales. An owner retrying a review item keeps the original cashier.
  if (!byRetry && s.cashierId !== actor.userId) throw AppError.forbidden();
  await requireBranch(tx, actor.businessId, s.branchId);
  const cashier = await tx.user.findFirst({ where: { id: s.cashierId, businessId: actor.businessId }, select: { id: true } });
  if (!cashier) throw AppError.badRequest('Unknown cashier');

  const paid = sumDecimals(s.payments.map((p) => new D(p.amount)));
  if (!paid.equals(new D(s.grandTotal))) throw new AppError(400, 'SALE_TOTALS_MISMATCH', 'Payments do not add up to the grand total');
  const taxSum = sumDecimals(s.lines.map((l) => new D(l.taxAmount)));
  if (!taxSum.equals(new D(s.taxTotal))) throw new AppError(400, 'SALE_TOTALS_MISMATCH', 'Line taxes do not add up to the tax total');

  const productMap = await requireProducts(tx, actor.businessId, s.lines.map((l) => l.productId));

  const creditAmount = sumDecimals(s.payments.filter((p) => p.method === 'CREDIT').map((p) => new D(p.amount)));
  let customerId: string | null = null;
  if (s.customerId) {
    await tx.$queryRaw`SELECT id FROM Customer WHERE id = ${s.customerId} FOR UPDATE`;
    const customer = await tx.customer.findFirst({ where: { id: s.customerId, businessId: actor.businessId } });
    if (!customer) throw AppError.badRequest('Unknown customer');
    customerId = customer.id;
  }
  if (creditAmount.gt(0)) {
    if (!customerId) throw new AppError(400, 'CREDIT_NEEDS_CUSTOMER', 'A credit sale needs a customer');
    const latest = await tx.customerLedger.findFirst({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { balanceAfter: true },
    });
    const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, select: { creditLimit: true } });
    const outstanding = latest?.balanceAfter ?? new D(0);
    if (outstanding.plus(creditAmount).gt(customer.creditLimit)) {
      throw new AppError(409, 'CREDIT_LIMIT_EXCEEDED', 'This sale would take the customer over their credit limit');
    }
  }

  // Stock out, and the sale lines that record it.
  const itemRows: Prisma.SaleItemCreateManySaleInput[] = [];
  for (const line of s.lines) {
    const product = productMap.get(line.productId)!;
    const qty = new D(line.quantity);
    const portions = product.trackBatches
      ? await allocateFifo(tx, actor.businessId, s.branchId, product.id, qty)
      : [{ batchNumber: null as string | null, batchId: null as string | null, quantity: qty }];

    let remainingTotal = new D(line.lineTotal);
    let remainingTax = new D(line.taxAmount);
    let remainingDiscount = new D(line.discount);
    portions.forEach((portion, index) => {
      const last = index === portions.length - 1;
      const share = (total: Prisma.Decimal) =>
        last ? total : toPaise(total.mul(portion.quantity).div(qty));
      const lineTotal = share(new D(line.lineTotal));
      const tax = share(new D(line.taxAmount));
      const discount = share(new D(line.discount));
      remainingTotal = remainingTotal.minus(last ? 0 : lineTotal);
      remainingTax = remainingTax.minus(last ? 0 : tax);
      remainingDiscount = remainingDiscount.minus(last ? 0 : discount);
      itemRows.push({
        productId: product.id,
        batchId: portion.batchId,
        quantity: portion.quantity,
        unitPrice: line.unitPrice,
        discount: last ? remainingDiscount : discount,
        gstRate: line.gstRate,
        taxAmount: last ? remainingTax : tax,
        lineTotal: last ? remainingTotal : lineTotal,
      });
    });

    for (const portion of portions) {
      await applyStockChange(tx, {
        branchId: s.branchId,
        productId: product.id,
        productSku: product.sku,
        trackBatches: product.trackBatches,
        type: 'SALE',
        quantityDelta: portion.quantity.negated(),
        batchNumber: portion.batchNumber,
        expiryDate: null,
        createdById: actor.userId,
        referenceType: 'Sale',
        referenceId: s.clientUuid,
      });
    }
  }

  await tx.sale.create({
    data: {
      businessId: actor.businessId,
      branchId: s.branchId,
      cashierId: s.cashierId,
      customerId,
      billNumber: s.billNumber,
      status: 'COMPLETED',
      subtotal: s.subtotal,
      discountTotal: s.discountTotal,
      taxTotal: s.taxTotal,
      roundOff: s.roundOff,
      grandTotal: s.grandTotal,
      clientUuid: s.clientUuid,
      deviceId: s.deviceId,
      createdAt: new Date(s.createdAt),
      items: { create: itemRows },
      payments: {
        create: s.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference ?? null })),
      },
    },
  });

  if (creditAmount.gt(0) && customerId) {
    const latest = await tx.customerLedger.findFirst({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { balanceAfter: true },
    });
    const outstanding = (latest?.balanceAfter ?? new D(0)).plus(creditAmount);
    await tx.customerLedger.create({
      data: { customerId, type: 'CREDIT_SALE', amount: creditAmount, balanceAfter: outstanding, note: s.billNumber },
    });
  }
}

interface Portion {
  batchNumber: string | null;
  batchId: string | null;
  quantity: Prisma.Decimal;
}

/** Takes stock from the earliest-expiring batches first. Fails if the batches do not cover the quantity. */
async function allocateFifo(
  tx: Prisma.TransactionClient,
  businessId: string,
  branchId: string,
  productId: string,
  qty: Prisma.Decimal,
): Promise<Portion[]> {
  void businessId;
  const batches = (await tx.batch.findMany({
    where: { branchId, productId, quantity: { gt: 0 } },
  })).sort((a, b) => compareBatchesForSale({ expiryDate: a.expiryDate, tieBreak: a.id }, { expiryDate: b.expiryDate, tieBreak: b.id }));
  let remaining = qty;
  const portions: Portion[] = [];
  for (const batch of batches) {
    if (remaining.lte(0)) break;
    const take = Prisma.Decimal.min(batch.quantity, remaining);
    portions.push({ batchNumber: batch.batchNumber, batchId: batch.id, quantity: take });
    remaining = remaining.minus(take);
  }
  if (remaining.gt(0)) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Not enough batch stock for this sale');
  return portions;
}

function toRecordView(r: {
  id: string;
  branchId: string;
  deviceId: string;
  clientUuid: string;
  entityType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  updatedAt: Date;
  createdAt: Date;
}) {
  return {
    id: r.id,
    branchId: r.branchId,
    deviceId: r.deviceId,
    clientUuid: r.clientUuid,
    entityType: r.entityType,
    status: r.status,
    attempts: r.attempts,
    lastError: r.lastError,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

export { toRecordView };
