import type { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { hashPassword } from '../../common/security/password.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type { z } from 'zod';
import type { createUserSchema, listUsersQuery, updateUserSchema } from './users.schemas.js';

const userView = {
  id: true,
  name: true,
  email: true,
  branchId: true,
  isActive: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { key: true, name: true } },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof userView }>;

function toView(user: UserRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    branchId: user.branchId,
    role: user.role.key,
    roleName: user.role.name,
    isActive: user.isActive,
    lockedUntil: user.lockedUntil,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

/**
 * User administration. Escalation rules:
 *  - Only unrestricted (not branch-scoped) users may manage users.
 *  - A user can only grant permissions they hold themselves.
 *  - Only SUPER_ADMIN may create, modify or grant SUPER_ADMIN.
 *  - Nobody can deactivate themselves or change their own role.
 */
export class UsersService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthPrincipal, query: z.infer<typeof listUsersQuery>) {
    requireUnrestricted(actor);
    const where: Prisma.UserWhereInput = {
      businessId: actor.businessId,
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { email: { contains: query.q } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.user.findMany({
        where,
        select: userView,
        orderBy: { createdAt: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.user.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return { items: rows.map(toView), page: query.page, pageSize: query.pageSize, total };
  }

  async listRoles(actor: AuthPrincipal) {
    requireUnrestricted(actor);
    const roles = await this.db.role.findMany({
      where: { OR: [{ businessId: null }, { businessId: actor.businessId }] },
      orderBy: { key: 'asc' },
      select: { key: true, name: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } } },
    });
    return roles.map((r) => ({
      key: r.key,
      name: r.name,
      isSystem: r.isSystem,
      permissions: r.permissions.map((p) => p.permission.key).sort(),
    }));
  }

  async create(actor: AuthPrincipal, input: z.infer<typeof createUserSchema>, ip?: string) {
    requireUnrestricted(actor);
    const roleId = await this.assertCanAssignRole(actor, input.roleKey);
    await this.assertBranchInBusiness(actor.businessId, input.branchId);

    const passwordHash = await hashPassword(input.password);
    let created: UserRow;
    try {
      created = await this.db.user.create({
        data: {
          businessId: actor.businessId,
          branchId: input.branchId ?? null,
          roleId,
          email: input.email,
          name: input.name,
          passwordHash,
        },
        select: userView,
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('A user with this e-mail already exists');
      throw err;
    }

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'user.create',
      entityType: 'User',
      entityId: created.id,
      after: toView(created),
      ipAddress: ip,
    });
    return toView(created);
  }

  async update(actor: AuthPrincipal, userId: string, input: z.infer<typeof updateUserSchema>, ip?: string) {
    requireUnrestricted(actor);
    const target = await this.db.user.findFirst({
      where: { id: userId, businessId: actor.businessId },
      select: userView,
    });
    if (!target) throw AppError.notFound('User not found');
    if (target.role.key === 'SUPER_ADMIN' && actor.roleKey !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only a Super Admin can modify a Super Admin');
    }

    const isSelf = target.id === actor.userId;
    if (isSelf && (input.isActive === false || (input.roleKey !== undefined && input.roleKey !== actor.roleKey))) {
      throw AppError.forbidden('You cannot deactivate yourself or change your own role');
    }

    const data: Prisma.UserUncheckedUpdateInput = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.branchId !== undefined) {
      await this.assertBranchInBusiness(actor.businessId, input.branchId);
      data.branchId = input.branchId;
    }
    if (input.roleKey !== undefined) data.roleId = await this.assertCanAssignRole(actor, input.roleKey);
    if (input.isActive !== undefined) data.isActive = input.isActive;
    if (input.unlockAccount) {
      data.lockedUntil = null;
      data.failedLoginAttempts = 0;
    }

    const updated = await this.db.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id: target.id }, data, select: userView });
      // Deactivation ends every active session immediately.
      if (input.isActive === false) {
        await tx.refreshToken.updateMany({ where: { userId: target.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return row;
    }, { isolationLevel: 'ReadCommitted' });

    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: input.isActive === false ? 'user.deactivate' : 'user.update',
      entityType: 'User',
      entityId: target.id,
      before: toView(target),
      after: toView(updated),
      ipAddress: ip,
    });
    return toView(updated);
  }

  private async assertCanAssignRole(actor: AuthPrincipal, roleKey: string): Promise<string> {
    const role = await this.db.role.findFirst({
      where: { key: roleKey, OR: [{ businessId: null }, { businessId: actor.businessId }] },
      select: { id: true, key: true, permissions: { select: { permission: { select: { key: true } } } } },
    });
    if (!role) throw AppError.badRequest(`Unknown role "${roleKey}"`);
    if (role.key === 'SUPER_ADMIN' && actor.roleKey !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only a Super Admin can assign the Super Admin role');
    }
    const missing = role.permissions.map((p) => p.permission.key).filter((k) => !actor.permissions.has(k));
    if (missing.length > 0) throw AppError.forbidden('You cannot assign a role with permissions you do not hold');
    return role.id;
  }

  private async assertBranchInBusiness(businessId: string, branchId: string | null | undefined): Promise<void> {
    if (!branchId) return;
    const branch = await this.db.branch.findFirst({ where: { id: branchId, businessId }, select: { id: true } });
    if (!branch) throw AppError.badRequest('Branch does not belong to this business');
  }
}

function requireUnrestricted(actor: AuthPrincipal): void {
  if (actor.branchId !== null) throw AppError.forbidden('Branch-scoped users cannot manage users');
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002';
}
