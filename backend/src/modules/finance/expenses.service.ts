import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { resolveOptionalBranch, resolveBranch } from '../../common/branch-scope.js';
import { toDateOnly } from '../../common/validation/dates.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { expenseCreateSchema, listExpensesQuery } from './finance.schemas.js';

/**
 * Business expenses. Expenses are financial records: there is no delete. A mistake is corrected
 * by recording the reversing amount with a clear description.
 */
export class ExpensesService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async create(actor: AuthPrincipal, input: z.infer<typeof expenseCreateSchema>, ip?: string) {
    // Business-wide expenses (branchId omitted) are for unscoped accounts only.
    const wantsBranch = Boolean(input.branchId ?? actor.branchId);
    const branchId = wantsBranch ? await resolveBranch(this.db, actor, input.branchId) : null;
    const created = await this.db.expense.create({
      data: {
        businessId: actor.businessId,
        branchId,
        category: input.category,
        description: input.description ?? null,
        amount: input.amount,
        paidAt: toDateOnly(input.paidAt),
        createdById: actor.userId,
      },
    });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'expense.create',
      entityType: 'Expense',
      entityId: created.id,
      after: { category: created.category, amount: created.amount.toFixed(2), branchId },
      ipAddress: ip,
    });
    return toView(created);
  }

  async list(actor: AuthPrincipal, query: z.infer<typeof listExpensesQuery>) {
    const branchId = await resolveOptionalBranch(this.db, actor, query.branchId);
    const where: Prisma.ExpenseWhereInput = {
      businessId: actor.businessId,
      ...(branchId ? { branchId } : {}),
      ...(query.category ? { category: query.category } : {}),
      ...(query.from && query.to ? { paidAt: { gte: toDateOnly(query.from), lte: toDateOnly(query.to) } } : {}),
    };
    const [rows, total, sum] = await this.db.$transaction([
      this.db.expense.findMany({
        where,
        orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.expense.count({ where }),
      this.db.expense.aggregate({ where, _sum: { amount: true } }),
    ], { isolationLevel: 'ReadCommitted' });
    return {
      items: rows.map(toView),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalAmount: (sum._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
    };
  }
}

function toView(e: { id: string; branchId: string | null; category: string; description: string | null; amount: Prisma.Decimal; paidAt: Date; createdAt: Date }) {
  return {
    id: e.id,
    branchId: e.branchId,
    category: e.category,
    description: e.description,
    amount: e.amount.toFixed(2),
    paidAt: e.paidAt.toISOString().slice(0, 10),
    createdAt: e.createdAt.toISOString(),
  };
}
