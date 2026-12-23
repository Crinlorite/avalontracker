import { prisma } from "@/lib/prisma";

// Ventana de recuperación de la papelera, común a web y app (spec §6.4).
export const TRASH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function trashDeadline(deletedAt: Date): Date {
  return new Date(deletedAt.getTime() + TRASH_TTL_MS);
}

// Al fusionar, los saltos se van a la ruta destino y en la origen queda una lápida de
// cada uno para que la app se entere. Esas lápidas llevan el instante de la ruta más
// 1 ms: así se distinguen, no salen en la papelera y no se restauran (los saltos
// siguen vivos en el destino).
export function movedHopDeletedAt(routeDeletedAt: Date): Date {
  return new Date(routeDeletedAt.getTime() + 1);
}
export function isMovedHop(hopDeletedAt: Date | null, routeDeletedAt: Date | null): boolean {
  return hopDeletedAt !== null && routeDeletedAt !== null && hopDeletedAt.getTime() === movedHopDeletedAt(routeDeletedAt).getTime();
}

// Barrido de la papelera en TODOS los mapas: tarea de fondo en
// instrumentation.ts, así también se vacía en los mapas que solo usa la
// app (antes solo corría en el GET web de rutas). Idempotente.
export async function sweepTrash(now = new Date()): Promise<{ hops: number; routes: number }> {
  const ttlAgo = new Date(now.getTime() - TRASH_TTL_MS);
  // 1) Saltos en la papelera más allá del TTL: ventana de recuperación cerrada.
  const hops = await prisma.routeHop.deleteMany({ where: { deletedAt: { lt: ttlAgo } } });
  // 2) Rutas enteras en la papelera más allá del TTL.
  const trashed = await prisma.route.deleteMany({ where: { deletedAt: { lt: ttlAgo } } });
  // 3) Rutas que ya no tienen ningún salto (ni vivo ni en la papelera):
  //    el paso 1 puede haber dejado huérfanas. Solo las que llevan más del
  //    TTL sin tocarse: la app sube las rutas antes que sus saltos (lotes de
  //    200), y una recién subida cuyo lote de saltos aún no ha llegado no se
  //    toca; si se borrara, esos saltos volverían como not_in_map y la app
  //    borraría la ruta del teléfono.
  const empty = await prisma.route.deleteMany({ where: { hops: { none: {} }, updatedAt: { lt: ttlAgo } } });
  // 4) Legado: EXPIRED viejas de antes de la papelera por salto.
  const legacy = await prisma.route.deleteMany({ where: { status: "EXPIRED", updatedAt: { lt: ttlAgo } } });
  return { hops: hops.count, routes: trashed.count + empty.count + legacy.count };
}
