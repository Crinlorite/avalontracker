import type { RouteStatus } from "@/generated/prisma/client";
import type { Tx } from "@/lib/map-lock";

// Versión de una ruta al cambiar sus portales. `updatedAt` se mueve siempre, para que la ruta
// vuelva a bajar a los móviles, pero eso no deja vieja la nota que alguien escribió sin conexión:
// aparte se guarda cuándo cambió algo de la propia ruta.
type Versions = { updatedAt: Date; contentAt: Date | null; hopsAt: Date | null };

/** Último cambio de la propia ruta. Cualquier escritura que no pase por aquí mueve `updatedAt` y cuenta como tal. */
export const routeContentAt = (r: Versions): Date =>
  r.contentAt && r.hopsAt?.getTime() === r.updatedAt.getTime() ? r.contentAt : r.updatedAt;

/** Lo que escribe quien cambia la propia ruta. */
export const OWN_CHANGE = { contentAt: null, hopsAt: null } as const;

export async function bumpRoute(tx: Tx, routeId: string, change: { status?: RouteStatus; deletedAt?: Date | null } = {}): Promise<void> {
  // Reservada antes de leerla: el borrado de una cuenta no espera al mapa.
  await tx.$queryRaw`SELECT id FROM "Route" WHERE id = ${routeId} FOR UPDATE`;
  const now = await tx.route.findUniqueOrThrow({ where: { id: routeId }, select: { status: true, deletedAt: true, updatedAt: true, contentAt: true, hopsAt: true } });
  const own = (change.status !== undefined && change.status !== now.status)
    || (change.deletedAt !== undefined && change.deletedAt?.getTime() !== now.deletedAt?.getTime());
  // Siempre hacia delante: el sello del borrado de una cuenta va por delante del reloj.
  const at = new Date(Math.max(Date.now(), now.updatedAt.getTime() + 1));
  await tx.route.update({
    where: { id: routeId },
    data: { ...change, version: { increment: 1 }, updatedAt: at, ...(own ? OWN_CHANGE : { contentAt: routeContentAt(now), hopsAt: at }) },
  });
}
