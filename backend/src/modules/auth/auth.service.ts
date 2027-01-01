import { randomUUID } from 'node:crypto';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { equaliseVerificationTime, hashPassword, verifyPassword } from '../../common/security/password.js';
import { generateRefreshToken, hashToken } from '../../common/security/refresh-token.js';
import type { AuditService } from '../audit/audit.service.js';
import type { AccessTokenService } from './access-token.js';
import { accessInclude, loadPrincipal, toPrincipal, toProfile } from './principal.js';
import type { AuthPrincipal, AuthSession, RequestContext } from './auth.types.js';

export interface AuthOptions {
  refreshTtlSeconds: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
}

const REUSE_MESSAGE = 'Refresh token already used. All sessions in this chain have been revoked.';

export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly tokens: AccessTokenService,
    private readonly audit: AuditService,
    private readonly options: AuthOptions,
  ) {}

  async login(input: { businessCode: string; email: string; password: string }, ctx: RequestContext): Promise<AuthSession> {
    const business = await this.db.business.findUnique({
      where: { code: input.businessCode },
      select: { id: true },
    });
    const user = business
      ? await this.db.user.findUnique({
          where: { businessId_email: { businessId: business.id, email: input.email } },
          include: accessInclude,
        })
      : null;

    if (!user) {
      await equaliseVerificationTime(input.password);
      throw AppError.unauthorized('Invalid business code, e-mail or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(423, 'ACCOUNT_LOCKED', 'Account is temporarily locked. Please try again later.');
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      const locking = attempts >= this.options.maxFailedLogins;
      await this.db.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: locking ? 0 : attempts,
          lockedUntil: locking ? new Date(Date.now() + this.options.lockoutMinutes * 60_000) : null,
        },
      });
      await this.audit.record({
        businessId: user.businessId,
        userId: user.id,
        action: locking ? 'auth.account_locked' : 'auth.login_failed',
        entityType: 'User',
        entityId: user.id,
        ipAddress: ctx.ip,
      });
      throw AppError.unauthorized('Invalid business code, e-mail or password');
    }

    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been deactivated');
    }

    if (user.business.status !== 'ACTIVE') {
      throw new AppError(403, 'BUSINESS_SUSPENDED', 'This business is not active. Contact StorePilot support.');
    }

    await this.db.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit.record({
      businessId: user.businessId,
      userId: user.id,
      action: 'auth.login',
      entityType: 'User',
      entityId: user.id,
      ipAddress: ctx.ip,
    });

    return this.issueSession(toPrincipal(user), randomUUID(), ctx);
  }

  /**
   * Rotates a refresh token. Each token is single-use. Presenting an already-used
   * token means it was copied or stolen, so the whole family is revoked.
   */
  async refresh(token: string, ctx: RequestContext): Promise<AuthSession> {
    const row = await this.db.refreshToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!row) throw AppError.unauthorized('Invalid refresh token');

    if (row.revokedAt) {
      await this.revokeFamily(row.familyId);
      throw AppError.unauthorized(REUSE_MESSAGE);
    }
    if (row.expiresAt <= new Date()) throw AppError.unauthorized('Refresh token has expired');

    // Atomic claim: only one concurrent request can rotate this token.
    const claimed = await this.db.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count !== 1) {
      await this.revokeFamily(row.familyId);
      throw AppError.unauthorized(REUSE_MESSAGE);
    }

    const principal = await loadPrincipal(this.db, row.userId);
    if (!principal) {
      await this.revokeFamily(row.familyId);
      throw AppError.unauthorized('Session is no longer valid');
    }
    return this.issueSession(principal, row.familyId, ctx);
  }

  /** Revokes the session family of the given token. Always succeeds, to avoid revealing token validity. */
  async logout(token: string): Promise<void> {
    const row = await this.db.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { familyId: true },
    });
    if (row) await this.revokeFamily(row.familyId);
  }

  async me(userId: string): Promise<AuthPrincipal> {
    const principal = await loadPrincipal(this.db, userId);
    if (!principal) throw AppError.unauthorized('Session is no longer valid');
    return principal;
  }

  async changePassword(
    userId: string,
    input: { currentPassword: string; newPassword: string },
    ctx: RequestContext,
  ): Promise<AuthSession> {
    const user = await this.db.user.findUnique({ where: { id: userId }, include: accessInclude });
    if (!user || !user.isActive) throw AppError.unauthorized('Session is no longer valid');

    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new AppError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
    }

    const passwordHash = await hashPassword(input.newPassword);
    await this.db.$transaction([
      this.db.user.update({ where: { id: user.id }, data: { passwordHash } }),
      // Sign out every other device: all existing refresh tokens are revoked.
      this.db.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ], { isolationLevel: 'ReadCommitted' });
    await this.audit.record({
      businessId: user.businessId,
      userId: user.id,
      action: 'auth.password_changed',
      entityType: 'User',
      entityId: user.id,
      ipAddress: ctx.ip,
    });

    return this.issueSession(toPrincipal(user), randomUUID(), ctx);
  }

  private async issueSession(principal: AuthPrincipal, familyId: string, ctx: RequestContext): Promise<AuthSession> {
    const refreshToken = generateRefreshToken();
    await this.db.refreshToken.create({
      data: {
        userId: principal.userId,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + this.options.refreshTtlSeconds * 1000),
        userAgent: ctx.userAgent?.slice(0, 255) ?? null,
        ipAddress: ctx.ip?.slice(0, 64) ?? null,
      },
    });
    return {
      tokenType: 'Bearer',
      accessToken: await this.tokens.issue(principal.userId),
      expiresIn: this.tokens.expiresIn,
      refreshToken,
      refreshExpiresIn: this.options.refreshTtlSeconds,
      user: toProfile(principal),
    };
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
