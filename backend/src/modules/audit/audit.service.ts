import type { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';

export interface AuditEvent {
  businessId: string;
  userId?: string | null;
  action: string; // e.g. "auth.login", "user.update"
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ipAddress?: string | undefined;
}

/**
 * Writes append-only audit records. Callers must never pass secrets
 * (passwords, hashes, tokens): only the safe projections defined per module.
 */
export class AuditService {
  constructor(private readonly db: Database) {}

  async record(event: AuditEvent): Promise<void> {
    await this.db.auditLog.create({
      data: {
        businessId: event.businessId,
        userId: event.userId ?? null,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId ?? null,
        before: event.before === undefined ? undefined : (event.before as Prisma.InputJsonValue),
        after: event.after === undefined ? undefined : (event.after as Prisma.InputJsonValue),
        ipAddress: event.ipAddress?.slice(0, 64) ?? null,
      },
    });
  }
}
