import { NextResponse, after } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole, PermissionError, permissionErrorMessage, applyRoleMappings, refreshMembersWithoutRole } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { logger } from "@/lib/logger";

const upsertSchema = z.object({
  discordRoleId: z.string().regex(/^\d{17,20}$/),
  discordRoleName: z.string().min(1).max(100),
  appRole: z.enum(["ADMIN", "EDITOR", "CONTRIBUTOR", "VIEWER"]),
});

type RouteParams = { params: Promise<{ clanId: string }> };

export async function GET(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId } = await params;
  try {
    await requireRole(session.user.id, clanId, "ADMIN", "GET");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }
  const mappings = await prisma.clanRoleMapping.findMany({ where: { clanId }, orderBy: { createdAt: "asc" } });
  return NextResponse.json(mappings);
}

export async function POST(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId } = await params;
  try {
    await requireRole(session.user.id, clanId, "ADMIN", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const parsed = upsertSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });

  const mapping = await prisma.clanRoleMapping.upsert({
    where: { clanId_discordRoleId: { clanId, discordRoleId: parsed.data.discordRoleId } },
    create: { clanId, ...parsed.data },
    update: { appRole: parsed.data.appRole, discordRoleName: parsed.data.discordRoleName },
  });

  await logAudit(clanId, session.user.id, "ROLE_MAPPING_CHANGE", undefined, parsed.data as Record<string, unknown>);

  await applyRoleMappings(clanId);
  // Quien aún no tenía rol puede tenerlo ahora; después de responder, que va persona a persona.
  after(() => refreshMembersWithoutRole(clanId).catch((err) => logger.warn({ err }, "role refresh after mapping change failed")));

  return NextResponse.json(mapping, { status: 201 });
}
