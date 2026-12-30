import { NextResponse } from "next/server";
import { z } from "zod";
import { portalSizeSchema } from "@/lib/portal-size";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireRole, PermissionError, permissionErrorMessage } from "@/lib/permissions";
import { apiError, internalError } from "@/lib/api-error";
import { logAudit } from "@/lib/audit";
import { withMapLock } from "@/lib/map-lock";
import { MAX_ROUTE_HOPS } from "@/lib/sync";
import { consumeToken, createLimiter } from "@/lib/rate-limit";

const hopLimiter = createLimiter({ windowMs: 60_000, max: 30 });

const appendSchema = z.object({
  fromZone: z.string().min(1).max(100),
  toZone: z.string().min(1).max(100),
  portalSize: portalSizeSchema,
  expiresAt: z.string().datetime(),
  allowBrokenChain: z.boolean().optional(),
});

type RouteParams = { params: Promise<{ clanId: string; routeId: string }> };

// POST /api/clans/:clanId/routes/:routeId/hops — añadir hop al final de la cadena.
export async function POST(request: Request, { params }: RouteParams) {
  const session = await auth();
  if (!session?.user?.id) return apiError("UNAUTHORIZED", 401, "Inicia sesión");
  const { clanId, routeId } = await params;

  try {
    await requireRole(session.user.id, clanId, "CONTRIBUTOR", "WRITE");
  } catch (e) {
    if (e instanceof PermissionError) return apiError(e.code, e.status, permissionErrorMessage(e), e.extra);
    return internalError(e);
  }

  const rl = consumeToken(hopLimiter, session.user.id);
  if (!rl.ok) return apiError("RATE_LIMITED", 429, "Demasiadas peticiones", { retryAfterMs: rl.retryAfterMs });

  const parsed = appendSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });
  }

  // Resolver zone IDs
  const [fromZoneRow, toZoneRow] = await Promise.all([
    prisma.zone.findUnique({ where: { name: parsed.data.fromZone }, select: { id: true } }),
    prisma.zone.findUnique({ where: { name: parsed.data.toZone }, select: { id: true } }),
  ]);
  if (!fromZoneRow) return apiError("VALIDATION_ERROR", 400, `Zona desconocida: ${parsed.data.fromZone}`, { zone: parsed.data.fromZone });
  if (!toZoneRow) return apiError("VALIDATION_ERROR", 400, `Zona desconocida: ${parsed.data.toZone}`, { zone: parsed.data.toZone });

  const userId = session.user.id;
  try {
    return await withMapLock(clanId, async (tx) => {
      const route = await tx.route.findFirst({
        where: { id: routeId, clanId, deletedAt: null },
        include: { hops: { where: { deletedAt: null }, orderBy: { order: "desc" }, take: 1 } },
      });
      if (!route) return apiError("NOT_FOUND", 404, "Ruta no encontrada");
      if (await tx.routeHop.count({ where: { routeId, deletedAt: null } }) >= MAX_ROUTE_HOPS) return apiError("VALIDATION_ERROR", 400, "Una ruta no puede tener más de 50 hops");

      // Validar que fromZone es ya un nodo del grafo (fromZone o toZone en alguna
      // hop de esta ruta) — permite ramificar libremente desde cualquier zona
      // visitada. Si la ruta está vacía, cualquier fromZone vale (primer hop).
      // También vale rehacer un tramo que está en la papelera de esta ruta.
      // allowBrokenChain escapa el check si quieres conectar grafos disjoints.
      const lastHop = route.hops[0];
      if (lastHop && !parsed.data.allowBrokenChain) {
        const fromInGraph = await tx.routeHop.findFirst({
          where: {
            routeId,
            OR: [
              { deletedAt: null, fromZone: { name: parsed.data.fromZone } },
              { deletedAt: null, toZone: { name: parsed.data.fromZone } },
              { deletedAt: { not: null }, fromZone: { name: parsed.data.fromZone }, toZone: { name: parsed.data.toZone } },
            ],
          },
          select: { id: true },
        });
        if (!fromInGraph) {
          return apiError(
            "VALIDATION_ERROR",
            400,
            `"${parsed.data.fromZone}" no está en el grafo de esta ruta. Para conectar desde fuera usa allowBrokenChain=true.`,
          );
        }
      }

      const nextOrder = lastHop ? lastHop.order + 1 : 0;

      // Un tramo que está en la papelera de esta ruta se recupera con los datos
      // nuevos: la lápida ocupa la clave (ruta, origen, destino) durante 7 días.
      const edge = { routeId, fromZoneId: fromZoneRow.id, toZoneId: toZoneRow.id };
      const data = { order: nextOrder, portalSize: parsed.data.portalSize, expiresAt: new Date(parsed.data.expiresAt) };
      const trashed = await tx.routeHop.findFirst({ where: { ...edge, deletedAt: { not: null } }, select: { id: true } });

      const hop = trashed ? await tx.routeHop.update({
        where: { id: trashed.id },
        data: { ...data, deletedAt: null, status: "ACTIVE", statusNote: null, statusSetById: null, statusSetAt: null },
        include: { fromZone: true, toZone: true },
      }) : await tx.routeHop.create({
        data: { ...edge, ...data },
        include: { fromZone: true, toZone: true },
      });

      // Bump version para optimistic concurrency, resucitar si estaba EXPIRED.
      await tx.route.update({
        where: { id: routeId },
        data: {
          version: { increment: 1 },
          status: route.status === "EXPIRED" ? "ACTIVE" : route.status,
        },
      });

      await logAudit(clanId, userId, "ROUTE_UPDATE", String(hop.id), {
        appendedHop: { from: parsed.data.fromZone, to: parsed.data.toZone, portalSize: parsed.data.portalSize },
      }, tx);

      return NextResponse.json(hop, { status: 201 });
    });
  } catch (err: unknown) {
    // P2002 = unique constraint @@unique([routeId, fromZoneId, toZoneId])
    // El tramo ya existe y está vivo: 409 con mensaje claro en vez de un
    // 500 genérico.
    if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "P2002") {
      return apiError("CONFLICT", 409, `El edge "${parsed.data.fromZone}" → "${parsed.data.toZone}" ya existe en esta ruta.`);
    }
    throw err;
  }
}
