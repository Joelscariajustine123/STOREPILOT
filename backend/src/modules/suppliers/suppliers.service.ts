import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { listSuppliersQuery, supplierCreateSchema, supplierPaymentSchema, supplierUpdateSchema } from './suppliers.schemas.js';

type Delegates = Pick<Prisma.TransactionClient, 'supplier' | 'purchase' | 'supplierPayment'>;
const D = Prisma.Decimal;

/**
 * Amount owed to a supplier: opening balance, plus received invoices, minus everything paid.
 * Ordered or cancelled purchases do not count until the goods are received.
 */
export async function payableBalance(client: Delegates, supplierId: string): Promise<Prisma.Decimal> {
  const supplier = await client.supplier.findUnique({ where: { id: supplierId }, select: { openingBalance: true } });
  const bills = await client.purchase.aggregate({
    where: { supplierId, status: 'RECEIVED' },
    _sum: { grandTotal: true },
  });
  const paid = await client.supplierPayment.aggregate({ where: { supplierId }, _sum: { amount: true } });
  return new D(supplier?.openingBalance ?? 0)
    .plus(bills._sum.grandTotal ?? 0)
    .minus(paid._sum.amount ?? 0);
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

export class SuppliersService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthPrincipal, query: z.infer<typeof listSuppliersQuery>) {
    const where: Prisma.SupplierWhereInput = {
      businessId: actor.businessId,
      ...(query.active === undefined ? {} : { isActive: query.active }),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { gstin: { contains: query.q.toUpperCase() } },
              { phone: { contains: query.q } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.supplier.findMany({ where, orderBy: { name: 'asc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.supplier.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    const items = await Promise.all(rows.map(async (s) => toSupplierView(s, await payableBalance(this.db, s.id))));
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async get(actor: AuthPrincipal, id: string) {
    const supplier = await this.requireSupplier(actor.businessId, id);
    return toSupplierView(supplier, await payableBalance(this.db, id));
  }

  async create(actor: AuthPrincipal, input: z.infer<typeof supplierCreateSchema>, ip?: string) {
    const created = await this.db.supplier.create({
      data: { businessId: actor.businessId, ...input, gstin: input.gstin ?? null, phone: input.phone ?? null, email: input.email ?? null, address: input.address ?? null },
    });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'supplier.create',
      entityType: 'Supplier',
      entityId: created.id,
      after: { name: created.name, gstin: created.gstin },
      ipAddress: ip,
    });
    return toSupplierView(created, await payableBalance(this.db, created.id));
  }

  async update(actor: AuthPrincipal, id: string, input: z.infer<typeof supplierUpdateSchema>, ip?: string) {
    const before = await this.requireSupplier(actor.businessId, id);
    try {
      const updated = await this.db.supplier.update({ where: { id }, data: input });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'supplier.update',
        entityType: 'Supplier',
        entityId: id,
        before: { name: before.name, isActive: before.isActive },
        after: { name: updated.name, isActive: updated.isActive },
        ipAddress: ip,
      });
      return toSupplierView(updated, await payableBalance(this.db, id));
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('Another supplier already uses this phone number');
      throw err;
    }
  }

  /**
   * Records a payment. With `purchaseId`, the payment settles that invoice and cannot exceed
   * its due amount. Without it, the payment reduces the supplier's balance and cannot exceed
   * what is payable. Concurrent payments to one supplier are serialised by a row lock.
   */
  async pay(actor: AuthPrincipal, supplierId: string, input: z.infer<typeof supplierPaymentSchema>, ip?: string) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Supplier WHERE id = ${supplierId} FOR UPDATE`;
      const supplier = await tx.supplier.findFirst({ where: { id: supplierId, businessId: actor.businessId }, select: { id: true } });
      if (!supplier) throw AppError.notFound('Supplier not found');

      const amount = new D(input.amount);
      if (input.purchaseId) {
        const purchase = await tx.purchase.findFirst({
          where: { id: input.purchaseId, supplierId, businessId: actor.businessId },
        });
        if (!purchase) throw AppError.notFound('Purchase not found for this supplier');
        if (purchase.status !== 'RECEIVED') {
          throw AppError.conflict('Payments can be recorded once the goods are received');
        }
        const due = purchase.grandTotal.minus(purchase.paidAmount);
        if (amount.gt(due)) {
          throw new AppError(409, 'PAYMENT_EXCEEDS_DUE', `Only ${due.toFixed(2)} is due on this invoice`);
        }
        await tx.purchase.update({ where: { id: purchase.id }, data: { paidAmount: { increment: amount } } });
      } else {
        const payable = await payableBalance(tx, supplierId);
        if (amount.gt(payable)) {
          throw new AppError(409, 'PAYMENT_EXCEEDS_DUE', `Only ${payable.toFixed(2)} is payable to this supplier`);
        }
      }

      const payment = await tx.supplierPayment.create({
        data: {
          supplierId,
          purchaseId: input.purchaseId ?? null,
          amount,
          method: input.method,
          reference: input.reference ?? null,
          createdById: actor.userId,
        },
      });
      return { payment, payable: await payableBalance(tx, supplierId) };
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'supplier.payment',
      entityType: 'SupplierPayment',
      entityId: result.payment.id,
      after: { supplierId, purchaseId: input.purchaseId ?? null, amount: result.payment.amount.toFixed(2) },
      ipAddress: ip,
    });
    return {
      paymentId: result.payment.id,
      supplierId,
      purchaseId: result.payment.purchaseId,
      amount: result.payment.amount.toFixed(2),
      method: result.payment.method,
      payable: result.payable.toFixed(2),
    };
  }

  private async requireSupplier(businessId: string, id: string) {
    const supplier = await this.db.supplier.findFirst({ where: { id, businessId } });
    if (!supplier) throw AppError.notFound('Supplier not found');
    return supplier;
  }
}

function toSupplierView(
  s: { id: string; name: string; gstin: string | null; phone: string | null; email: string | null; address: string | null; openingBalance: Prisma.Decimal; isActive: boolean },
  payable: Prisma.Decimal,
) {
  return {
    id: s.id,
    name: s.name,
    gstin: s.gstin,
    phone: s.phone,
    email: s.email,
    address: s.address,
    openingBalance: s.openingBalance.toFixed(2),
    payable: payable.toFixed(2),
    isActive: s.isActive,
  };
}
