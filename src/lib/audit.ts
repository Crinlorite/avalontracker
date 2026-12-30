import { prisma } from "@/lib/prisma";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";

export type AuditAction =
  | "CLAN_CREATE" | "CLAN_UPDATE" | "CLAN_DELETE"
  | "MEMBER_ROLE_SYNCED" | "MEMBER_LEFT"
  | "ROUTE_CREATE" | "ROUTE_UPDATE" | "ROUTE_DISABLE" | "ROUTE_DELETE"
  | "ROUTE_HOPS_DELETE" | "ROUTE_HOPS_RESTORE"
  | "ANCHOR_STATUS_UPDATE"
  | "HOP_STATUS_CHANGED" | "HOP_EXTENDED" | "HOP_DELETE"
  | "SETTINGS_CHANGE" | "ROLE_MAPPING_CHANGE" | "WEBHOOK_UPDATE"
  | "MAP_CONVERTED_TO_CLAN"
  | "DISCORD_LOGIN_FIRST";

type TxClient = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$extends" | "$use">;

export async function logAudit(
  clanId: string,
  userId: string,
  action: AuditAction,
  targetId?: string,
  details?: Record<string, unknown>,
  tx?: TxClient,
): Promise<void> {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: {
      clanId,
      userId,
      action,
      targetId: targetId ?? null,
      details: (details ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

/**
 * Limpieza periódica del historial: lo que se apunta es quién hizo qué, no copias de datos que ya no están.
 * - El texto de una nota sale cuando su ruta o su salto se elimina del todo (fin de la papelera). Mientras existen hace
 *   falta: dice de quién es la nota si su autor pide borrar la cuenta.
 * - Una dirección de webhook es un secreto: antes se apuntaba entera.
 */
export async function scrubAudit(): Promise<number> {
  const routes = await prisma.$executeRaw`
    UPDATE "AuditLog" a SET details = a.details - 'notes'
    WHERE a.action IN ('ROUTE_UPDATE', 'ROUTE_DISABLE') AND jsonb_typeof(a.details->'notes') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "Route" r WHERE r.id = a."targetId")`;
  const hops = await prisma.$executeRaw`
    UPDATE "AuditLog" a SET details = a.details - 'statusNote'
    WHERE a.action IN ('HOP_STATUS_CHANGED', 'HOP_EXTENDED') AND jsonb_typeof(a.details->'statusNote') IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM "RouteHop" h WHERE h.id::text = a."targetId")`;
  const webhooks = await prisma.$executeRaw`
    UPDATE "AuditLog" a SET details = jsonb_set(a.details, '{discordWebhookUrl}', '"changed"')
    WHERE a.action = 'SETTINGS_CHANGE' AND a.details->>'discordWebhookUrl' <> 'changed'`;
  return routes + hops + webhooks;
}
