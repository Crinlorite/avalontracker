import { LRUCache } from "lru-cache";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

// Actividad de los invitados (User.lastSeenAt). Vive aparte de lib/guest.ts para que
// permissions.ts pueda usarla sin arrastrar el borrado de cuentas.
const TOUCH_EVERY_MS = 60 * 60 * 1000;

// Marca actividad del invitado (como mucho una escritura por hora).
export async function touchGuest(userId: string): Promise<void> {
  await prisma.user.updateMany({
    where: { id: userId, isGuest: true, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(Date.now() - TOUCH_EVERY_MS) } }] },
    data: { lastSeenAt: new Date() },
  });
}

// Lo mismo con la fila ya leída: solo va a la base si toca, y un fallo al apuntarlo
// no puede tumbar la petición de la que sale.
export async function touchIfGuest(user: { id: string; isGuest: boolean; lastSeenAt: Date | null }): Promise<void> {
  if (!user.isGuest || (user.lastSeenAt && Date.now() - user.lastSeenAt.getTime() < TOUCH_EVERY_MS)) return;
  await touchGuest(user.id).catch((err) => logger.warn({ err }, "guest activity not recorded"));
}

// Usar un mapa cuenta también para el invitado que lo creó, lo use quien lo use: con
// cuenta o por un enlace de ver. Como mucho una consulta por mapa y hora.
const mapsTouched = new LRUCache<string, number>({ max: 5000 });
export async function touchMapOwner(clanId: string): Promise<void> {
  const now = Date.now();
  if (now - (mapsTouched.get(clanId) ?? 0) < TOUCH_EVERY_MS) return;
  try {
    await prisma.user.updateMany({
      where: { isGuest: true, clansCreated: { some: { id: clanId } }, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: new Date(now - TOUCH_EVERY_MS) } }] },
      data: { lastSeenAt: new Date(now) },
    });
    mapsTouched.set(clanId, now);
  } catch (err) {
    logger.warn({ err }, "map activity not recorded");
  }
}
