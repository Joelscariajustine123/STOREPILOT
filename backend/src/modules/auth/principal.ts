import type { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import type { AuthPrincipal, UserProfile } from './auth.types.js';

/** Loads role and permissions in one query. */
export const accessInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  business: { select: { status: true } },
} satisfies Prisma.UserInclude;

export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof accessInclude }>;

export function toPrincipal(user: UserWithAccess): AuthPrincipal {
  return {
    userId: user.id,
    businessId: user.businessId,
    branchId: user.branchId,
    roleKey: user.role.key,
    name: user.name,
    email: user.email,
    permissions: new Set(user.role.permissions.map((rp) => rp.permission.key)),
  };
}

export function toProfile(principal: AuthPrincipal): UserProfile {
  return {
    id: principal.userId,
    name: principal.name,
    email: principal.email,
    businessId: principal.businessId,
    branchId: principal.branchId,
    role: principal.roleKey,
    permissions: [...principal.permissions].sort(),
  };
}

/** Returns the principal for an active user, or null if the user is missing or deactivated. */
export async function loadPrincipal(db: Database, userId: string): Promise<AuthPrincipal | null> {
  const user = await db.user.findUnique({ where: { id: userId }, include: accessInclude });
  if (!user || !user.isActive || user.business.status !== 'ACTIVE') return null;
  return toPrincipal(user);
}
