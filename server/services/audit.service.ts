import { db } from '../../src/db/index.ts';
import { auditLogs } from '../../src/db/schema.ts';

export interface AuditLogInput {
  organizationId?: string | null;
  userId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: Record<string, unknown>;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      organizationId: input.organizationId ?? null,
      userId: input.userId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      detailsJson: input.details ?? {},
    });
  } catch (error) {
    // Audit logging must not crash user-facing auth flows, but must always be logged server-side.
    console.error('[Audit] Failed to record audit log:', error);
  }
}
