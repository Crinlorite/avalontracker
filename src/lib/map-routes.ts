import { prisma } from "@/lib/prisma";
import type { RouteView } from "@/hooks/useClanRoutes";

// Rutas activas con saltos vivos, en la misma forma que GET /api/clans/{id}/routes
// (sin los barridos de mantenimiento). Para /m/<token> y la API de enlaces.
// Se devuelve ya serializado (fechas como ISO), igual que lo recibe el cliente.
export async function loadActiveRoutes(clanId: string): Promise<{ routes: RouteView[]; now: string }> {
  const now = new Date();
  const rows = await prisma.route.findMany({
    where: { clanId, status: "ACTIVE", deletedAt: null },
    include: {
      hops: { where: { deletedAt: null }, orderBy: { order: "asc" }, include: { fromZone: true, toZone: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  // Un enlace de ver no identifica a nadie: tampoco lleva el nombre visible del autor, que la página no enseña. Se listan los campos uno
  // a uno para que un dato interno nuevo (autor de una nota, quién desactivó…) no salga sin querer.
  const routes: RouteView[] = rows.map((r) => ({
    id: r.id, clanId: "", status: r.status, version: r.version, notes: r.notes,
    updatedAt: r.updatedAt.toISOString(), createdAt: r.createdAt.toISOString(),
    createdBy: { id: "", discordUsername: "", displayName: null, globalNickname: null, discordAvatar: null },
    hops: r.hops.map((h) => ({
      id: h.id, order: h.order, portalSize: h.portalSize, expiresAt: h.expiresAt.toISOString(),
      status: h.status, statusNote: h.statusNote, fromZone: h.fromZone, toZone: h.toZone,
    })),
  }));
  return { routes, now: now.toISOString() };
}
