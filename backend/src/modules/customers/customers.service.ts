import { Prisma } from '@prisma/client';
import type { z } from 'zod';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { collectionSchema, customerCreateSchema, customerUpdateSchema, ledgerQuery, listCustomersQuery } from './customers.schemas.js';

const D = Prisma.Decimal;

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/**
 * Customers and their credit ledger. The outstanding balance is the balanceAfter of the newest
 * ledger row. Credit sales are posted by billing when sync lands (Phase 10); this module records
 * collections and exposes the balance and credit limit.
 */
export class CustomersService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthPrincipal, query: z.infer<typeof listCustomersQuery>) {
    const where: Prisma.CustomerWhereInput = {
      businessId: actor.businessId,
      ...(query.active === undefined ? {} : { isActive: query.active }),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { phone: { contains: query.q } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.customer.findMany({ where, orderBy: { name: 'asc' }, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.customer.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    const items = await Promise.all(rows.map(async (c) => toCustomerView(c, await this.outstanding(this.db, c.id))));
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async get(actor: AuthPrincipal, id: string) {
    const customer = await this.requireCustomer(actor.businessId, id);
    return toCustomerView(customer, await this.outstanding(this.db, id));
  }

  async create(actor: AuthPrincipal, input: z.infer<typeof customerCreateSchema>, ip?: string) {
    try {
      const created = await this.db.customer.create({
        data: {
          businessId: actor.businessId,
          name: input.name,
          phone: input.phone ?? null,
          email: input.email ?? null,
          gstin: input.gstin ?? null,
          address: input.address ?? null,
          creditLimit: input.creditLimit,
        },
      });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'customer.create',
        entityType: 'Customer',
        entityId: created.id,
        after: { name: created.name, creditLimit: created.creditLimit.toFixed(2) },
        ipAddress: ip,
      });
      return toCustomerView(created, new D(0));
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('Another customer already uses this phone number');
      throw err;
    }
  }

  async update(actor: AuthPrincipal, id: string, input: z.infer<typeof customerUpdateSchema>, ip?: string) {
    const before = await this.requireCustomer(actor.businessId, id);
    try {
      const updated = await this.db.customer.update({ where: { id }, data: input });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'customer.update',
        entityType: 'Customer',
        entityId: id,
        before: { creditLimit: before.creditLimit.toFixed(2), isActive: before.isActive },
        after: { creditLimit: updated.creditLimit.toFixed(2), isActive: updated.isActive },
        ipAddress: ip,
      });
      return toCustomerView(updated, await this.outstanding(this.db, id));
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('Another customer already uses this phone number');
      throw err;
    }
  }

  /** Records money received. Cannot exceed the outstanding balance. Serialised by a row lock. */
  async collect(actor: AuthPrincipal, customerId: string, input: z.infer<typeof collectionSchema>, ip?: string) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Customer WHERE id = ${customerId} FOR UPDATE`;
      await this.requireCustomer(actor.businessId, customerId, tx);

      const owed = await this.outstanding(tx, customerId);
      const amount = new D(input.amount);
      if (amount.gt(owed)) {
        throw new AppError(409, 'PAYMENT_EXCEEDS_DUE', `Only ${owed.toFixed(2)} is outstanding for this customer`);
      }
      const balanceAfter = owed.minus(amount);
      await tx.customerLedger.create({
        data: {
          customerId,
          type: 'PAYMENT_RECEIVED',
          amount: amount.negated(),
          balanceAfter,
          note: [input.method, input.reference].filter(Boolean).join(' ') || null,
        },
      });
      return { balanceAfter };
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'customer.collection',
      entityType: 'Customer',
      entityId: customerId,
      after: { amount: input.amount, method: input.method, balanceAfter: result.balanceAfter.toFixed(2) },
      ipAddress: ip,
    });
    return { customerId, amount: new D(input.amount).toFixed(2), method: input.method, outstanding: result.balanceAfter.toFixed(2) };
  }

  async ledger(actor: AuthPrincipal, customerId: string, query: z.infer<typeof ledgerQuery>) {
    await this.requireCustomer(actor.businessId, customerId);
    const where = { customerId };
    const [rows, total] = await this.db.$transaction([
      this.db.customerLedger.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.customerLedger.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return {
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        amount: r.amount.toFixed(2),
        balanceAfter: r.balanceAfter.toFixed(2),
        referenceId: r.referenceId,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
      page: query.page,
      pageSize: query.pageSize,
      total,
    };
  }

  /** Outstanding balance: the balanceAfter of the newest ledger row, or zero. */
  private async outstanding(client: Pick<Prisma.TransactionClient, 'customerLedger'>, customerId: string): Promise<Prisma.Decimal> {
    const latest = await client.customerLedger.findFirst({
      where: { customerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { balanceAfter: true },
    });
    return latest?.balanceAfter ?? new D(0);
  }

  private async requireCustomer(businessId: string, id: string, client: Pick<Database, 'customer'> = this.db) {
    const customer = await client.customer.findFirst({ where: { id, businessId } });
    if (!customer) throw AppError.notFound('Customer not found');
    return customer;
  }
}

function toCustomerView(
  c: { id: string; name: string; phone: string | null; email: string | null; gstin: string | null; address: string | null; creditLimit: Prisma.Decimal; isActive: boolean },
  outstanding: Prisma.Decimal,
) {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email,
    gstin: c.gstin,
    address: c.address,
    creditLimit: c.creditLimit.toFixed(2),
    outstanding: outstanding.toFixed(2),
    isActive: c.isActive,
  };
}
