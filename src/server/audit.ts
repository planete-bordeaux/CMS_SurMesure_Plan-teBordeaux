import "server-only";
import { and, desc, eq, lt } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { auditLog, user, type AuditEntry } from "@/lib/db/schema";
import type { Actor } from "./access";

/** Journal d'audit : qui a fait quoi, quand, sur quel site. */

export type AuditAction =
  | "content.update"
  | "content.create"
  | "content.delete"
  | "content.restore"
  | "conflict.resolve"
  | "media.upload"
  | "media.delete"
  | "member.invite"
  | "member.role"
  | "member.remove"
  | "member.link"
  | "site.connect"
  | "site.update"
  | "site.delete"
  | "config.update"
  | "seasons.update"
  | "space.create";

export async function recordAudit(entry: {
  actor: Actor;
  organizationId: string;
  siteId?: string | null;
  action: AuditAction;
  target?: string | null;
  commitSha?: string | null;
  meta?: Record<string, unknown>;
  ip?: string | null;
}) {
  await db.insert(auditLog).values({
    organizationId: entry.organizationId,
    siteId: entry.siteId ?? null,
    actorId: entry.actor.id,
    actorLabel: entry.actor.name ? `${entry.actor.name} <${entry.actor.email}>` : entry.actor.email,
    action: entry.action,
    target: entry.target ?? null,
    commitSha: entry.commitSha ?? null,
    meta: entry.meta ?? null,
    ip: entry.ip ?? null,
  });
}

export type AuditRow = AuditEntry & { actorName: string | null; actorEmail: string | null };

export async function siteAudit(siteId: string, { limit = 50, before }: { limit?: number; before?: Date } = {}): Promise<AuditRow[]> {
  const rows = await db
    .select({ entry: auditLog, actorName: user.name, actorEmail: user.email })
    .from(auditLog)
    .leftJoin(user, eq(user.id, auditLog.actorId))
    .where(before ? and(eq(auditLog.siteId, siteId), lt(auditLog.createdAt, before)) : eq(auditLog.siteId, siteId))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r.entry, actorName: r.actorName, actorEmail: r.actorEmail }));
}
