import { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { equaliseVerificationTime, hashPassword, verifyPassword } from '../../common/security/password.js';
import type { AccessTokenService } from '../auth/access-token.js';
import type { AuditService } from '../audit/audit.service.js';
import type { BusinessTotals, PlatformPrincipal } from './platform.types.js';

const D = Prisma.Decimal;
const MAX_BUSINESSES = 500;

export interface PlatformOptions {
  maxFailedLogins: number;
  lockoutMinutes: number;
}

export interface BusinessSummary {
  id: string;
  code: string;
  name: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  owners: { name: string; email: string; isActive: boolean }[];
  staffCount: number;
  totals: BusinessTotals;
}

/**
 * Platform operations: sign in, list and create businesses, see each business's
 * transaction totals, and suspend or restore a business. It deliberately exposes no
 * products, customers, stock or individual bills.
 */
export class PlatformService {
  constructor(
    private readonly db: Database,
    private readonly tokens: AccessTokenService,
    private readonly audit: AuditService,
    private readonly options: PlatformOptions,
  ) {}

  async login(input: { email: string; password: string }) {
    const admin = await this.db.platformAdmin.findUnique({ where: { email: input.email } });
    if (!admin) {
      await equaliseVerificationTime(input.password);
      throw AppError.unauthorized('Invalid e-mail or password');
    }
    if (admin.lockedUntil && admin.lockedUntil > new Date()) {
      throw new AppError(423, 'ACCOUNT_LOCKED', 'Account is temporarily locked. Please try again later.');
    }
    const valid = await verifyPassword(admin.passwordHash, input.password);
    if (!valid) {
      const attempts = admin.failedLoginAttempts + 1;
      const locking = attempts >= this.options.maxFailedLogins;
      await this.db.platformAdmin.update({
        where: { id: admin.id },
        data: {
          failedLoginAttempts: locking ? 0 : attempts,
          lockedUntil: locking ? new Date(Date.now() + this.options.lockoutMinutes * 60_000) : null,
        },
      });
      throw AppError.unauthorized('Invalid e-mail or password');
    }
    if (!admin.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated');

    await this.db.platformAdmin.update({
      where: { id: admin.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    return {
      tokenType: 'Bearer' as const,
      accessToken: await this.tokens.issue(admin.id),
      expiresIn: this.tokens.expiresIn,
      admin: { id: admin.id, name: admin.name, email: admin.email },
    };
  }

  async principalFor(adminId: string): Promise<PlatformPrincipal | null> {
    const admin = await this.db.platformAdmin.findUnique({ where: { id: adminId } });
    if (!admin || !admin.isActive) return null;
    return { adminId: admin.id, email: admin.email, name: admin.name };
  }

  async listBusinesses(): Promise<BusinessSummary[]> {
    const businesses = await this.db.business.findMany({
      orderBy: { createdAt: 'desc' },
      take: MAX_BUSINESSES,
      select: { id: true, code: true, name: true, status: true, createdAt: true },
    });
    return this.summarise(businesses);
  }

  async getBusiness(id: string): Promise<BusinessSummary> {
    const business = await this.db.business.findUnique({
      where: { id },
      select: { id: true, code: true, name: true, status: true, createdAt: true },
    });
    if (!business) throw AppError.notFound('Business not found');
    const [summary] = await this.summarise([business]);
    return summary!;
  }

  async createBusiness(
    input: { code: string; name: string; ownerName: string; ownerEmail: string; ownerPassword: string },
    adminId: string,
  ): Promise<BusinessSummary> {
    const existing = await this.db.business.findUnique({ where: { code: input.code }, select: { id: true } });
    if (existing) throw AppError.conflict(`Business code "${input.code}" is already in use`);

    const ownerRole = await this.db.role.findFirst({ where: { businessId: null, key: 'OWNER' }, select: { id: true } });
    if (!ownerRole) throw new AppError(500, 'ROLES_MISSING', 'System roles are missing. Run the role seed first.');

    const passwordHash = await hashPassword(input.ownerPassword);
    const business = await this.db.$transaction(
      async (tx) => {
        const created = await tx.business.create({ data: { code: input.code, name: input.name } });
        await tx.branch.create({ data: { businessId: created.id, code: 'MAIN', name: 'Main branch' } });
        await tx.user.create({
          data: {
            businessId: created.id,
            roleId: ownerRole.id,
            email: input.ownerEmail,
            name: input.ownerName,
            passwordHash,
          },
        });
        return created;
      },
      { isolationLevel: 'ReadCommitted' },
    );

    await this.audit.record({
      businessId: business.id,
      action: 'platform.business_created',
      entityType: 'Business',
      entityId: business.id,
      after: { code: business.code, createdBy: adminId },
    });
    return this.getBusiness(business.id);
  }

  async setBusinessStatus(id: string, status: 'ACTIVE' | 'SUSPENDED', adminId: string): Promise<BusinessSummary> {
    const business = await this.db.business.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!business) throw AppError.notFound('Business not found');
    if (business.status !== status) {
      await this.db.business.update({ where: { id }, data: { status } });
      await this.audit.record({
        businessId: id,
        action: status === 'SUSPENDED' ? 'platform.business_suspended' : 'platform.business_restored',
        entityType: 'Business',
        entityId: id,
        before: { status: business.status },
        after: { status, changedBy: adminId },
      });
    }
    return this.getBusiness(id);
  }

  /** Builds summaries for many businesses with a fixed number of queries. */
  private async summarise(
    businesses: { id: string; code: string; name: string; status: 'ACTIVE' | 'SUSPENDED' | string; createdAt: Date }[],
  ): Promise<BusinessSummary[]> {
    if (businesses.length === 0) return [];
    const ids = businesses.map((b) => b.id);

    const [sales, refunds, owners, staff] = await Promise.all([
      this.db.sale.groupBy({
        by: ['businessId'],
        where: { businessId: { in: ids }, status: 'COMPLETED' },
        _count: { _all: true },
        _sum: { grandTotal: true },
        _max: { createdAt: true },
      }),
      this.db.$queryRaw<{ businessId: string; refund: string }[]>`
        SELECT s.businessId AS businessId, CAST(COALESCE(SUM(r.refundAmount), 0) AS CHAR) AS refund
        FROM SalesReturn r
        JOIN Sale s ON s.id = r.saleId
        WHERE s.businessId IN (${Prisma.join(ids)})
        GROUP BY s.businessId`,
      this.db.user.findMany({
        where: { businessId: { in: ids }, role: { key: 'OWNER' } },
        orderBy: { createdAt: 'asc' },
        select: { businessId: true, name: true, email: true, isActive: true },
      }),
      this.db.user.groupBy({
        by: ['businessId'],
        where: { businessId: { in: ids }, isActive: true },
        _count: { _all: true },
      }),
    ]);

    const salesBy = new Map(sales.map((s) => [s.businessId, s]));
    const refundBy = new Map(refunds.map((r) => [r.businessId, new D(r.refund)]));
    const staffBy = new Map(staff.map((s) => [s.businessId, s._count._all]));

    return businesses.map((b) => {
      const s = salesBy.get(b.id);
      const gross = new D(s?._sum.grandTotal ?? 0);
      const refund = refundBy.get(b.id) ?? new D(0);
      return {
        id: b.id,
        code: b.code,
        name: b.name,
        status: b.status as 'ACTIVE' | 'SUSPENDED',
        createdAt: b.createdAt.toISOString(),
        owners: owners
          .filter((o) => o.businessId === b.id)
          .map((o) => ({ name: o.name, email: o.email, isActive: o.isActive })),
        staffCount: staffBy.get(b.id) ?? 0,
        totals: {
          bills: s?._count._all ?? 0,
          grossAmount: gross.toFixed(2),
          refundAmount: refund.toFixed(2),
          netAmount: gross.minus(refund).toFixed(2),
          lastSaleAt: s?._max.createdAt ? s._max.createdAt.toISOString() : null,
        },
      };
    });
  }
}
