import type { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { BranchCreateInput, BranchUpdateInput } from './branches.schemas.js';

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/**
 * Branch management. Listing is open to every signed-in account (a branch account sees only its own
 * branch). Creating and changing branches needs branch:manage and an unrestricted account.
 */
export class BranchesService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthPrincipal) {
    return this.db.branch.findMany({
      where: { businessId: actor.businessId, ...(actor.branchId ? { id: actor.branchId } : {}) },
      orderBy: { code: 'asc' },
    });
  }

  async get(actor: AuthPrincipal, id: string) {
    if (actor.branchId && actor.branchId !== id) throw AppError.notFound('Branch not found');
    const branch = await this.db.branch.findFirst({ where: { id, businessId: actor.businessId } });
    if (!branch) throw AppError.notFound('Branch not found');
    return branch;
  }

  async create(actor: AuthPrincipal, input: BranchCreateInput) {
    this.assertUnrestricted(actor);
    try {
      const branch = await this.db.branch.create({
        data: {
          businessId: actor.businessId,
          code: input.code,
          name: input.name,
          address: input.address ?? null,
          phone: input.phone ?? null,
        },
      });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'branch.create',
        entityType: 'Branch',
        entityId: branch.id,
        after: { code: branch.code, name: branch.name },
      });
      return branch;
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('A branch with this code already exists');
      throw err;
    }
  }

  async update(actor: AuthPrincipal, id: string, input: BranchUpdateInput) {
    this.assertUnrestricted(actor);
    const before = await this.get(actor, id);
    const data: Prisma.BranchUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.address !== undefined) data.address = input.address;
    if (input.phone !== undefined) data.phone = input.phone;
    if (input.status !== undefined) data.status = input.status;
    const updated = await this.db.branch.update({ where: { id: before.id }, data });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'branch.update',
      entityType: 'Branch',
      entityId: id,
      before: { name: before.name, status: before.status },
      after: { name: updated.name, status: updated.status },
    });
    return updated;
  }

  private assertUnrestricted(actor: AuthPrincipal): void {
    if (actor.branchId) throw AppError.forbidden('Branch-scoped accounts cannot manage branches');
  }
}
