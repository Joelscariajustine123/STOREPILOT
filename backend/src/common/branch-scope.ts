import type { Database } from '../database/prisma.js';
import { AppError } from './errors/app-error.js';
import type { AuthPrincipal } from '../modules/auth/auth.types.js';

/**
 * A branch-scoped account always works in its own branch, and must not name another.
 * An unrestricted account must name a branch, which must belong to the caller's business.
 */
export async function resolveBranch(db: Database, actor: AuthPrincipal, requested?: string | null): Promise<string> {
  if (actor.branchId) {
    if (requested && requested !== actor.branchId) throw AppError.forbidden();
    return actor.branchId;
  }
  if (!requested) throw AppError.badRequest('branchId is required for this account');
  const branch = await db.branch.findFirst({ where: { id: requested, businessId: actor.businessId }, select: { id: true } });
  if (!branch) throw AppError.notFound('Branch not found');
  return branch.id;
}

/**
 * For reports and lists: a branch-scoped account is always limited to its own branch.
 * An unrestricted account may name a branch, or omit it to see the whole business.
 */
export async function resolveOptionalBranch(
  db: Database,
  actor: AuthPrincipal,
  requested?: string | null,
): Promise<string | undefined> {
  if (actor.branchId) {
    if (requested && requested !== actor.branchId) throw AppError.forbidden();
    return actor.branchId;
  }
  if (!requested) return undefined;
  const branch = await db.branch.findFirst({ where: { id: requested, businessId: actor.businessId }, select: { id: true } });
  if (!branch) throw AppError.notFound('Branch not found');
  return branch.id;
}
