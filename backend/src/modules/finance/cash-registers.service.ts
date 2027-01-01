import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { resolveBranch } from '../../common/branch-scope.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { closeRegisterSchema, listRegistersQuery, openRegisterSchema } from './finance.schemas.js';

const D = Prisma.Decimal;

/**
 * Cash registers (drawers). Expected cash = opening cash + cash collected on this register's sales
 * - cash refunds on those sales. Refunds are assumed to be paid in cash (the return record has no method).
 * The difference against the counted cash is reported on close. Only the opener, or an unscoped
 * account, can close a register.
 */
export class CashRegistersService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async open(actor: AuthPrincipal, input: z.infer<typeof openRegisterSchema>, ip?: string) {
    const branchId = await resolveBranch(this.db, actor, input.branchId);
    const register = await this.db.$transaction(async (tx) => {
      const existing = await tx.cashRegister.findFirst({
        where: { cashierId: actor.userId, status: 'OPEN' },
        select: { id: true },
      });
      if (existing) throw AppError.conflict('You already have an open cash register; close it first');
      return tx.cashRegister.create({
        data: { businessId: actor.businessId, branchId, cashierId: actor.userId, openingCash: input.openingCash },
      });
    }, { isolationLevel: 'ReadCommitted' });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'cash.open',
      entityType: 'CashRegister',
      entityId: register.id,
      after: { branchId, openingCash: register.openingCash.toFixed(2) },
      ipAddress: ip,
    });
    return toView(register, null);
  }

  async close(actor: AuthPrincipal, id: string, input: z.infer<typeof closeRegisterSchema>, ip?: string) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM CashRegister WHERE id = ${id} FOR UPDATE`;
      const register = await tx.cashRegister.findFirst({ where: { id, businessId: actor.businessId } });
      if (!register || (actor.branchId && register.branchId !== actor.branchId)) {
        throw AppError.notFound('Cash register not found');
      }
      if (register.cashierId !== actor.userId && actor.branchId) {
        throw AppError.forbidden();
      }
      if (register.status !== 'OPEN') throw AppError.conflict('This cash register is already closed');

      const cashSales = await tx.payment.aggregate({
        where: { method: 'CASH', sale: { cashRegisterId: id, status: 'COMPLETED' } },
        _sum: { amount: true },
      });
      const cashRefunds = await tx.salesReturn.aggregate({
        where: { sale: { cashRegisterId: id } },
        _sum: { refundAmount: true },
      });
      const expected = register.openingCash
        .plus(cashSales._sum.amount ?? 0)
        .minus(cashRefunds._sum.refundAmount ?? 0);

      const closed = await tx.cashRegister.update({
        where: { id },
        data: {
          status: 'CLOSED',
          expectedCash: expected,
          closingCash: input.closingCash,
          closedAt: new Date(),
        },
      });
      return closed;
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'cash.close',
      entityType: 'CashRegister',
      entityId: id,
      after: { expectedCash: result.expectedCash?.toFixed(2), closingCash: result.closingCash?.toFixed(2) },
      ipAddress: ip,
    });
    return toView(result, result.expectedCash);
  }

  async list(actor: AuthPrincipal, query: z.infer<typeof listRegistersQuery>) {
    const branchFilter = actor.branchId ?? query.branchId;
    const where: Prisma.CashRegisterWhereInput = {
      businessId: actor.businessId,
      ...(branchFilter ? { branchId: branchFilter } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.cashRegister.findMany({
        where,
        orderBy: { openedAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.cashRegister.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return {
      items: rows.map((r) => toView(r, r.expectedCash)),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }
}

function toView(
  r: { id: string; branchId: string; cashierId: string; status: string; openingCash: Prisma.Decimal; openedAt: Date; closedAt: Date | null; closingCash: Prisma.Decimal | null; expectedCash: Prisma.Decimal | null },
  expected: Prisma.Decimal | null,
) {
  const counted = r.closingCash;
  return {
    id: r.id,
    branchId: r.branchId,
    cashierId: r.cashierId,
    status: r.status,
    openingCash: r.openingCash.toFixed(2),
    expectedCash: expected ? expected.toFixed(2) : null,
    closingCash: counted ? counted.toFixed(2) : null,
    difference: expected && counted ? new D(counted).minus(expected).toFixed(2) : null,
    openedAt: r.openedAt.toISOString(),
    closedAt: r.closedAt ? r.closedAt.toISOString() : null,
  };
}
