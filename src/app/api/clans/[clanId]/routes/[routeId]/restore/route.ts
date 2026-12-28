import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireRole, PermissionError, permissionErrorMessage } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { isMovedHop, movedHopDeletedAt } from "@/lib/trash";
import { ERASED_ROUTE } from "@/lib/account-deletion/ghost";
import { withMapLock } from "@/lib/map-lock";
import { MAX_ADD_MINUTES } from "@/lib/time";

// POST /api/clans/[clanId]/routes/[routeId]/restore
//
// Restaura hops soft-deleteados (deletedAt = null). Si el cliente pasa
// `hopIds` en el body, restaura solo esos. Si no, restaura todos los
// hops soft-deleteados de la route. Bumpea version para optimistic
// concurrency.
//
// Una ruta en la que no quedaría ningún portal con tiempo no se restaura tal cual (no
// saldría en el mapa y el barrido acabaría eliminándola): se responde 409 con
// reason=ROUTE_EXPIRED y el cliente repite con `extendMinutes`, el tiempo desde ahora
// para los portales restaurados que ya han caducado.

const bodySchema = z.object({
  hopIds: z.array(z.number().int()).max(100).optional(),
  extendMinutes: z.number().int().min(1).max(MAX_ADD_MINUTES).optional(),
}).strict();

type RouteParams = { params: Promise<{ clanId: string; routeId: string }> };

export async function POST(req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId } = await params;
  try {
    await requireRole(session.user.id, clanId, "EDITOR", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const raw = await req.text();
  let input: z.infer<typeof bodySchema> = {};
  if (raw.trim()) {
    let json: unknown;
    try { json = JSON.parse(raw); } catch { return apiError("VALIDATION_ERROR", 400, "JSON inválido"); }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Body inválido", { issues: parsed.error.issues });
    input = parsed.data;
  }

  const { hopIds, extendMinutes } = input;
  const userId = session.user.id;
  try {
    return await withMapLock(clanId, async (tx) => {
      const route = await tx.route.findFirst({
        where: { id: routeId, clanId, NOT: ERASED_ROUTE }, // lo borrado con una cuenta no se restaura
        include: { hops: true },
      });
      if (!route) return apiError("NOT_FOUND", 404, "Ruta no encontrada");

      const trashed = route.hops.filter((h) => h.deletedAt !== null && !isMovedHop(h.deletedAt, route.deletedAt));
      if (trashed.length === 0) return apiError("VALIDATION_ERROR", 400, "Esta ruta no tiene hops borrados");
      const restoring = hopIds?.length ? trashed.filter((h) => hopIds.includes(h.id)) : trashed;
      if (restoring.length === 0) return apiError("VALIDATION_ERROR", 400, "Ningún hopId está en la papelera");

      const now = Date.now();
      const hasTime = (h: { expiresAt: Date }) => h.expiresAt.getTime() > now;
      const expired = restoring.filter((h) => !hasTime(h));
      if (extendMinutes === undefined && ![...restoring, ...route.hops.filter((h) => h.deletedAt === null)].some(hasTime)) {
        return apiError("CONFLICT", 409, "Todos los portales de esta ruta han caducado. Indica cuánto tiempo les queda para recuperarla.", { reason: "ROUTE_EXPIRED" });
      }

      // Si es una ruta fusionada, vuelve sin las lápidas de lo que se llevó el destino.
      if (route.deletedAt) await tx.routeHop.deleteMany({ where: { routeId, deletedAt: movedHopDeletedAt(route.deletedAt) } });
      await tx.routeHop.updateMany({ where: { id: { in: restoring.map((h) => h.id) } }, data: { deletedAt: null } });
      if (extendMinutes !== undefined) {
        const ids = expired.map((h) => h.id);
        await tx.routeHop.updateMany({ where: { id: { in: ids } }, data: { expiresAt: new Date(now + extendMinutes * 60_000) } });
        await tx.routeHop.updateMany({ where: { id: { in: ids }, status: "EXPIRED" }, data: { status: "ACTIVE" } });
      }
      const reactivated = route.status === "EXPIRED";
      await tx.route.update({
        where: { id: routeId },
        data: { version: { increment: 1 }, deletedAt: null, ...(reactivated ? { status: "ACTIVE" as const } : {}) },
      });
      await logAudit(clanId, userId, "ROUTE_HOPS_RESTORE", routeId, {
        hopIds: restoring.map((h) => h.id), reactivated, ...(extendMinutes !== undefined ? { extendMinutes } : {}),
      }, tx);
      return NextResponse.json({ ok: true, restored: restoring.length, reactivated });
    });
  } catch (err) {
    return internalError(err);
  }
}
