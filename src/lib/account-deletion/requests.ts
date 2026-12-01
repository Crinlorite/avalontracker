// Solicitudes de borrado de cuenta. Pedir no borra nada: crea (o devuelve) la
// solicitud pendiente de la cuenta. Como mucho una pendiente por cuenta, por
// el índice único de `pendingKey`.
import { Prisma, type AccountDeletionRequest } from "../../generated/prisma/client";
import { deletionDeadline } from "./deadline";
import { DELETED_USER_DISCORD_ID } from "./ghost";

export type DeletionVia = "app" | "web" | "email" | "restore";

export const REQUEST_ID_RE = /^c[a-z0-9]{20,30}$/;

// Cuánto se guardan la cuenta, el dispositivo y las huellas de una solicitud
// cerrada: 7 meses (212 días, decidido el 1-dic). Tiene que durar más que la
// copia de seguridad más vieja, para poder repetir un borrado tras restaurarla.
export const RECORD_KEEP_DAYS = 212;
export const RECORD_KEEP_MS = RECORD_KEEP_DAYS * 24 * 60 * 60 * 1000;

/** La cuenta no existe o es la fantasma: no hay nada que pedir. */
export class NoAccountError extends Error {
  constructor() { super("No existe esa cuenta"); this.name = "NoAccountError"; }
}

type Db = Prisma.TransactionClient;

export function getPendingRequest(db: Db, userId: string): Promise<AccountDeletionRequest | null> {
  return db.accountDeletionRequest.findUnique({ where: { pendingKey: userId } });
}

export async function hasPendingDeletion(db: Db, userId: string): Promise<boolean> {
  return (await db.accountDeletionRequest.count({ where: { pendingKey: userId } })) > 0;
}

/**
 * Crea la solicitud pendiente, o devuelve la que ya hay (`created: false`).
 * Se llama con el cliente, no dentro de una transacción: tras un P2002 una
 * transacción queda abortada y no se podría releer.
 */
export async function createDeletionRequest(
  db: Db,
  input: { userId: string; via: DeletionVia; deviceId?: string | null; now?: Date },
): Promise<{ request: AccountDeletionRequest; created: boolean }> {
  const user = await db.user.findUnique({ where: { id: input.userId }, select: { id: true, discordId: true, isGuest: true } });
  if (!user || user.discordId === DELETED_USER_DISCORD_ID) throw new NoAccountError();

  const existing = await getPendingRequest(db, user.id);
  if (existing) return { request: existing, created: false };

  // El dispositivo solo se apunta si es de esta cuenta.
  const device = input.deviceId
    ? await db.deviceToken.findFirst({ where: { id: input.deviceId, userId: user.id }, select: { id: true, createdAt: true } })
    : null;
  const now = input.now ?? new Date();
  try {
    const request = await db.accountDeletionRequest.create({
      data: {
        userId: user.id, pendingKey: user.id, isGuest: user.isGuest, via: input.via,
        deviceId: device?.id ?? null, deviceSince: device?.createdAt ?? null,
        requestedAt: now, deadline: deletionDeadline(now),
      },
    });
    return { request, created: true };
  } catch (e) {
    // Otra petición ganó la carrera: la suya es la pendiente.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await getPendingRequest(db, user.id);
      if (winner) return { request: winner, created: false };
    }
    throw e;
  }
}

/** Anula la pendiente de la cuenta. `true` si había una. */
export async function cancelPendingRequest(db: Db, userId: string, now: Date = new Date()): Promise<boolean> {
  const r = await db.accountDeletionRequest.updateMany({
    where: { pendingKey: userId, status: "PENDING" },
    data: { status: "CANCELLED", closedAt: now, pendingKey: null },
  });
  return r.count > 0;
}

/** Anula una solicitud por su id, si sigue pendiente. */
export async function cancelRequestById(db: Db, requestId: string, now: Date = new Date()): Promise<boolean> {
  const r = await db.accountDeletionRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status: "CANCELLED", closedAt: now, pendingKey: null },
  });
  return r.count > 0;
}

/** Lo que se le enseña al dueño: id, estado y fechas. */
export function publicRequest(r: AccountDeletionRequest): { id: string; status: "pending"; requestedAt: string; deadline: string } {
  return { id: r.id, status: "pending", requestedAt: r.requestedAt.toISOString(), deadline: r.deadline.toISOString() };
}

/** A los 7 meses de cerrarse, una solicitud pierde la cuenta, el dispositivo y las huellas: quedan fechas y recuentos. */
export async function scrubClosedRequests(db: Db, now: Date = new Date()): Promise<number> {
  const r = await db.accountDeletionRequest.updateMany({
    where: { status: { not: "PENDING" }, closedAt: { lt: new Date(now.getTime() - RECORD_KEEP_MS) }, userId: { not: null } },
    data: { userId: null, deviceId: null, tokenHashes: Prisma.DbNull },
  });
  return r.count;
}
