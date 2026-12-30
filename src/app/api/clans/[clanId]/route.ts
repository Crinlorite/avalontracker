import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole, PermissionError, permissionErrorMessage } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { isDiscordWebhookUrl } from "@/lib/webhook-url";

const patchSchema = z.object({
  name: z.string().min(3).max(40).optional(),
  // Solo se acepta una URL de webhook Discord real — bloqueo de SSRF.
  discordWebhookUrl: z.string()
    .refine(isDiscordWebhookUrl, "Debe ser una URL válida de webhook Discord (discord.com/api/webhooks/...)")
    .nullable()
    .optional(),
  anchorZoneId: z.number().int().positive().nullable().optional(),
}).strict();

type RouteParams = { params: Promise<{ clanId: string }> };

export async function GET(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId } = await params;

  let role;
  try {
    ({ role } = await requireRole(session.user.id, clanId, "VIEWER", "GET"));
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const clan = await prisma.clan.findUnique({
    where: { id: clanId },
    include: {
      _count: { select: { members: true, routes: true } },
      anchorZone: { select: { id: true, name: true, type: true, tier: true, hasHideout: true, isRest: true, isCapital: true } },
    },
  });
  // anchorSecurityLevel/anchorNotes/anchorNotesAt se devuelven por
  // defecto al ser campos top-level del Clan model — no hace falta
  // añadirlos al select.
  if (!clan) return apiError("NOT_FOUND", 404, "Clan no encontrado");
  // La URL del webhook de Discord es un secreto (con ella se publica como el
  // clan y se puede borrar el webhook): solo la ve ADMIN, que es quien la
  // edita en Ajustes. Al resto se le devuelve null.
  // `myRole` es el de quien pregunta: la lista de miembros se corta en 500.
  return NextResponse.json({ ...clan, discordWebhookUrl: role === "ADMIN" ? clan.discordWebhookUrl : null, myRole: role });
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId } = await params;

  try {
    await requireRole(session.user.id, clanId, "ADMIN", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });

  const clan = await prisma.clan.update({
    where: { id: clanId },
    data: parsed.data,
  });

  // La dirección del webhook es un secreto: se apunta que cambió, no cuál es.
  const { discordWebhookUrl, ...rest } = parsed.data;
  await logAudit(clanId, session.user.id, "SETTINGS_CHANGE", undefined,
    discordWebhookUrl === undefined ? rest : { ...rest, discordWebhookUrl: discordWebhookUrl === null ? null : "changed" });

  return NextResponse.json(clan);
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId } = await params;

  try {
    await requireRole(session.user.id, clanId, "ADMIN", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  await prisma.clan.delete({ where: { id: clanId } });
  return new NextResponse(null, { status: 204 });
}
