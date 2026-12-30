import { NextResponse, after } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole, PermissionError, permissionErrorMessage, applyRoleMappings, refreshMembersWithoutRole } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { logger } from "@/lib/logger";

type RouteParams = { params: Promise<{ clanId: string; id: string }> };

const patchSchema = z.object({ appRole: z.enum(["ADMIN", "EDITOR", "CONTRIBUTOR", "VIEWER"]) });

// Cambia el rol de una asignación que existe. Si otra persona la ha quitado, 404: no se vuelve a crear.
export async function PATCH(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, id } = await params;
  try {
    await requireRole(session.user.id, clanId, "ADMIN", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const mappingId = Number(id);
  if (!Number.isInteger(mappingId)) return apiError("VALIDATION_ERROR", 400, "ID inválido");
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });

  const [mapping] = await prisma.clanRoleMapping.updateManyAndReturn({ where: { id: mappingId, clanId }, data: { appRole: parsed.data.appRole } });
  if (!mapping) return apiError("NOT_FOUND", 404, "Mapping no encontrado");

  await logAudit(clanId, session.user.id, "ROLE_MAPPING_CHANGE", undefined, { discordRoleId: mapping.discordRoleId, discordRoleName: mapping.discordRoleName, appRole: mapping.appRole });
  await applyRoleMappings(clanId);
  after(() => refreshMembersWithoutRole(clanId).catch((err) => logger.warn({ err }, "role refresh after mapping change failed")));

  return NextResponse.json(mapping);
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, id } = await params;
  try {
    await requireRole(session.user.id, clanId, "ADMIN", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const mappingId = Number(id);
  if (!Number.isInteger(mappingId)) return apiError("VALIDATION_ERROR", 400, "ID inválido");

  const mapping = await prisma.clanRoleMapping.findFirst({ where: { id: mappingId, clanId } });
  if (!mapping) return apiError("NOT_FOUND", 404, "Mapping no encontrado");

  await prisma.clanRoleMapping.delete({ where: { id: mappingId } });

  await logAudit(clanId, session.user.id, "ROLE_MAPPING_CHANGE", undefined, { deleted: mapping.discordRoleId });

  await applyRoleMappings(clanId);

  return new NextResponse(null, { status: 204 });
}
