import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { requireRole, PermissionError, permissionErrorMessage } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { withMapLock, type Tx } from "@/lib/map-lock";
import { MAX_ADD_MINUTES } from "@/lib/time";

// `addMinutes` suma sobre el tiempo que tenga el portal al guardar (o desde ahora, si ya
// ha caducado): dos personas que suman a la vez no se pisan. `expiresAt` fija la hora.
const patchSchema = z.object({
  expiresAt: z.string().datetime().optional(),
  addMinutes: z.number().int().min(1).max(MAX_ADD_MINUTES).optional(),
  status: z.enum(["ACTIVE", "EXPIRED", "COLLAPSED", "WATCHED"]).optional(),
  statusNote: z.string().max(100).nullable().optional(),
}).strict().refine((d) => d.expiresAt === undefined || d.addMinutes === undefined, { message: "expiresAt y addMinutes no van juntos" });

// El salto, si sigue vivo en una ruta viva de este mapa.
function livingHop(tx: Tx, clanId: string, routeId: string, id: number) {
  return tx.routeHop.findFirst({ where: { id, routeId, deletedAt: null, route: { clanId, deletedAt: null } } });
}

type RouteParams = { params: Promise<{ clanId: string; routeId: string; hopId: string }> };

export async function PATCH(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId, hopId } = await params;
  try {
    await requireRole(session.user.id, clanId, "CONTRIBUTOR", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const hopIdInt = Number(hopId);
  if (!Number.isInteger(hopIdInt)) return apiError("VALIDATION_ERROR", 400, "hopId inválido");

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });

  const userId = session.user.id;
  const { addMinutes, status, statusNote } = parsed.data;
  try {
    return await withMapLock(clanId, async (tx) => {
      const hop = await livingHop(tx, clanId, routeId, hopIdInt);
      if (!hop) return apiError("NOT_FOUND", 404, "Hop no encontrado");
      const now = Date.now();
      const expiresAt = addMinutes !== undefined ? new Date(Math.max(hop.expiresAt.getTime(), now) + addMinutes * 60_000)
        : parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined;
      // Con tiempo por delante, un portal caducado vuelve a estar abierto (como al restaurar).
      const reopened = status === undefined && hop.status === "EXPIRED" && !!expiresAt && expiresAt.getTime() > now;
      // El estado y su nota son de quien los tocó por última vez, aunque solo cambie el texto.
      const marked = status !== undefined || (statusNote !== undefined && statusNote !== hop.statusNote);
      const updated = await tx.routeHop.update({
        where: { id: hopIdInt },
        data: {
          expiresAt,
          status: reopened ? "ACTIVE" : status,
          statusNote,
          statusSetById: marked ? userId : undefined,
          statusSetAt: marked ? new Date(now) : undefined,
        },
      });
      await tx.route.update({ where: { id: routeId }, data: { version: { increment: 1 } } });
      await logAudit(clanId, userId, status !== undefined ? "HOP_STATUS_CHANGED" : "HOP_EXTENDED", String(hopIdInt), {
        ...parsed.data,
        // La nota se apunta solo si cambia: quien la reenvía igual no es quien la escribió.
        statusNote: statusNote === hop.statusNote ? undefined : statusNote,
        ...(expiresAt ? { expiresAt: expiresAt.toISOString() } : {}),
      }, tx);
      return NextResponse.json(updated);
    });
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(_req: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId, hopId } = await params;
  try {
    await requireRole(session.user.id, clanId, "EDITOR", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const hopIdInt = Number(hopId);
  if (!Number.isInteger(hopIdInt)) return apiError("VALIDATION_ERROR", 400, "hopId inválido");

  // A la papelera (7 días), como al borrar por saltos desde la lista: así el borrado se
  // sincroniza con la app. Con el último salto vivo va también la ruta entera, en el
  // mismo instante.
  const userId = session.user.id;
  try {
    return await withMapLock(clanId, async (tx) => {
      if (!(await livingHop(tx, clanId, routeId, hopIdInt))) return apiError("NOT_FOUND", 404, "Hop no encontrado");
      const now = new Date();
      await tx.routeHop.update({ where: { id: hopIdInt }, data: { deletedAt: now } });
      const alive = await tx.routeHop.count({ where: { routeId, deletedAt: null } });
      await tx.route.update({ where: { id: routeId }, data: { version: { increment: 1 }, ...(alive === 0 ? { deletedAt: now } : {}) } });
      await logAudit(clanId, userId, "HOP_DELETE", String(hopIdInt), undefined, tx);
      return new NextResponse(null, { status: 204 });
    });
  } catch (err) {
    return internalError(err);
  }
}
