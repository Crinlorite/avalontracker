import type { RouteStatus } from "@/generated/prisma/client";
import type { Tx } from "@/lib/map-lock";

// Sube la versión de la ruta cuando cambian sus portales. Sin otro cambio en la ruta conserva
// `updatedAt`: el móvil compara esa fecha al subir la nota de la ruta, y un portal ampliado por otra
// persona no la deja vieja. Los portales llevan la suya y bajan por ella. En una ruta caducada la
// fecha sí cuenta: el barrido borra las que llevan 7 días sin tocarse.
export async function bumpRoute(tx: Tx, routeId: string, change: { status?: RouteStatus; deletedAt?: Date | null } = {}): Promise<void> {
  const now = await tx.route.findUniqueOrThrow({ where: { id: routeId }, select: { status: true, deletedAt: true, updatedAt: true } });
  const changed = (change.status !== undefined && change.status !== now.status)
    || (change.deletedAt !== undefined && change.deletedAt?.getTime() !== now.deletedAt?.getTime());
  await tx.route.update({
    where: { id: routeId },
    data: { ...change, version: { increment: 1 }, updatedAt: changed || now.status === "EXPIRED" ? undefined : now.updatedAt },
  });
}
