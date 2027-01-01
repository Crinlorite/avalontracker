import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole, PermissionError, permissionErrorMessage } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { parseIfMatch } from "@/lib/version-check";
import { consumeToken, createLimiter } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit";
import { trashDeadline } from "@/lib/trash";
import { withMapLock } from "@/lib/map-lock";
import { bumpRoute, ownChange } from "@/lib/route-version";

const patchLim = createLimiter({ windowMs: 60_000, max: 60 });

const patchSchema = z.object({
  notes: z.string().max(200).nullable().optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
}).strict();

type RouteParams = { params: Promise<{ clanId: string; routeId: string }> };

export async function GET(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId } = await params;
  try {
    await requireRole(session.user.id, clanId, "VIEWER", "GET");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const route = await prisma.route.findFirst({
    where: { id: routeId, clanId },
    include: {
      // Solo hops vivos: los soft-deleted no son parte funcional de la
      // ruta hasta que se restauren o se hard-deleteen tras 2 días.
      hops: {
        where: { deletedAt: null },
        orderBy: { order: "asc" },
        include: { fromZone: true, toZone: true },
      },
    },
  });
  if (!route) return apiError("NOT_FOUND", 404, "Ruta no encontrada");
  return NextResponse.json(route);
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId } = await params;

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });

  const wantsDisable = parsed.data.status === "DISABLED";
  const minRole = wantsDisable ? "CONTRIBUTOR" : "CONTRIBUTOR";
  try {
    await requireRole(session.user.id, clanId, minRole, "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const rl = consumeToken(patchLim, session.user.id);
  if (!rl.ok) return apiError("RATE_LIMITED", 429, "Demasiadas actualizaciones", { retryAfterMs: rl.retryAfterMs });

  const ifMatch = parseIfMatch(request.headers.get("if-match"));
  const userId = session.user.id;
  try {
    return await withMapLock(clanId, async (tx) => {
      const current = await tx.route.findFirst({ where: { id: routeId, clanId, deletedAt: null } });
      if (!current) return apiError("NOT_FOUND", 404, "Ruta no encontrada");
      if (ifMatch !== null && ifMatch !== current.version) {
        return apiError("CONFLICT", 409, "Alguien ya editó esta ruta; recarga", { currentVersion: current.version });
      }
      const updated = await tx.route.update({
        where: { id: routeId },
        data: {
          notes: parsed.data.notes === undefined ? undefined : parsed.data.notes,
          status: parsed.data.status,
          disabledAt: wantsDisable ? new Date() : null,
          disabledById: wantsDisable ? userId : null,
          ...ownChange(current),
          version: { increment: 1 },
        },
      });
      // La nota se apunta solo si cambia: quien la reenvía igual no es quien la escribió.
      const { notes, ...rest } = parsed.data;
      await logAudit(clanId, userId, wantsDisable ? "ROUTE_DISABLE" : "ROUTE_UPDATE", routeId, { ...rest, ...(notes !== undefined && notes !== current.notes ? { notes } : {}) }, tx);
      return NextResponse.json(updated);
    });
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId } = await params;
  try {
    await requireRole(session.user.id, clanId, "EDITOR", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  // Si el cliente pasa ?hops=ID1,ID2,... borramos solo esos hops (path
  // partial delete). Si no, comportamiento clásico: borrar la Route
  // entera (cascadea los hops). El uso típico del partial delete es
  // cuando la fila de la lista representa solo UN camino (path-route)
  // de una Route con bifurcaciones — borrar la Route entera mataría
  // también a los hermanos, que el usuario no espera.
  const url = new URL(req.url);
  const hopsParam = url.searchParams.get("hops");
  let hopIdsToDelete: number[] | null = null;
  if (hopsParam) {
    hopIdsToDelete = hopsParam
      .split(",")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isInteger(n) && n > 0);
    if (hopIdsToDelete.length === 0) {
      return apiError("VALIDATION_ERROR", 400, "hops query param inválido");
    }
  }

  // Soft-delete: se marcan con deletedAt y quedan en la papelera hasta que el barrido
  // de fondo los elimina (TRASH_TTL_MS).
  // Ruta y saltos van juntos, con el mapa cerrado y la misma fecha: por ella se sabe qué
  // saltos cayeron con la ruta cuando la app la restaura.
  const userId = session.user.id;
  try {
    return await withMapLock(clanId, async (tx) => {
      const route = await tx.route.findFirst({
        where: { id: routeId, clanId },
        include: { hops: { where: { deletedAt: null }, select: { id: true } } },
      });
      if (!route) return apiError("NOT_FOUND", 404, "Ruta no encontrada");
      const alive = route.hops.map((h) => h.id);
      const targetHopIds = hopIdsToDelete ? alive.filter((id) => hopIdsToDelete.includes(id)) : alive;
      if (hopIdsToDelete && targetHopIds.length === 0) {
        return apiError("VALIDATION_ERROR", 400, "Ningún hopId pertenece a la ruta");
      }
      // Repetir un borrado ya hecho no cambia nada: conserva su fecha.
      if (route.deletedAt && targetHopIds.length === 0) return new NextResponse(null, { status: 204 });

      // Si no queda ningún salto vivo, se va la ruta entera.
      const wholeRoute = targetHopIds.length === alive.length;
      const now = new Date();
      await tx.routeHop.updateMany({ where: { id: { in: targetHopIds } }, data: { deletedAt: now } });
      await bumpRoute(tx, routeId, wholeRoute ? { deletedAt: now } : {});
      await logAudit(clanId, userId, wholeRoute ? "ROUTE_DELETE" : "ROUTE_HOPS_DELETE", routeId, {
        hopIds: targetHopIds,
        softDeletedAt: now.toISOString(),
        recoverableUntil: trashDeadline(now).toISOString(),
      }, tx);
      return new NextResponse(null, { status: 204 });
    });
  } catch (err) {
    return internalError(err);
  }
}
