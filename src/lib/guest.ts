import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { AppRole, Prisma } from "@/generated/prisma/client";
import { ROLE_HIERARCHY, invalidateRoleCache } from "@/lib/permissions";
import { signBody, verifySignature } from "@/lib/hmac";
import { logger } from "@/lib/logger";
import { deleteAccount, restampAfterCommit } from "@/lib/account-deletion/delete-account";
import { hasPendingDeletion, scrubClosedRequests } from "@/lib/account-deletion/requests";

export { touchGuest } from "@/lib/guest-activity";

// Cuentas invitadas: permiten usar un mapa personal sin Discord. El
// invitado es un User normal con isGuest=true e identificadores
// sintéticos; la sesión es el mismo JWT de NextAuth (proveedor «guest»).
//
// Reclamar: antes de entrar con Discord, el invitado pide una cookie
// firmada (HMAC con AUTH_SECRET, 20 min) con su id. En el callback de
// Discord se verifica y se pasan sus datos a la cuenta real.

export const CLAIM_COOKIE = "avalon_guest_claim";
// Más que los 15 min que da Auth.js para volver de Discord: quien tarde (crear la cuenta,
// verificación en dos pasos) no entra sin sus mapas.
export const CLAIM_TTL_MS = 20 * 60 * 1000;
// Invitados sin actividad durante este tiempo se borran con sus mapas.
export const GUEST_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET no configurado");
  return s;
}

export async function createGuestUser() {
  const tag = crypto.randomBytes(9).toString("base64url");
  return prisma.user.create({
    data: {
      discordId: `guest_${tag}`,
      discordUsername: "Guest",
      email: `guest_${tag}@guest.invalid`,
      isGuest: true,
      lastSeenAt: new Date(),
    },
    select: { id: true, discordUsername: true },
  });
}

export function signClaim(guestId: string, now = Date.now()): string {
  const payload = `${guestId}.${now + CLAIM_TTL_MS}`;
  return `${payload}.${signBody(payload, secret())}`;
}

// Devuelve el id del invitado si la cookie es auténtica y no ha caducado.
export function verifyClaim(value: string | undefined, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [guestId, exp, sig] = parts;
  if (!/^[a-z0-9]{10,40}$/i.test(guestId) || !/^\d{10,16}$/.test(exp) || !/^[0-9a-f]{64}$/.test(sig)) return null;
  if (!verifySignature(`${guestId}.${exp}`, sig, secret())) return null;
  if (Number(exp) < now) return null;
  return guestId;
}

// Reserva la cuenta hasta el final de la transacción: la purga y la fusión de un mismo
// invitado van una detrás de otra, y quien llega después ve lo que hizo la primera.
async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
}

// La fusión se deshace: el invitado tiene una solicitud de borrado pendiente.
class MergeBlockedByDeletion extends Error {}

// Pasa todo lo del invitado a la cuenta real y borra el invitado. Solo
// actúa si `guestId` sigue siendo un invitado y es distinto del destino.
// Devuelve cuántos mapas se han pasado (0 si no había nada que hacer). Un
// invitado con una solicitud de borrado pendiente no se fusiona: sus datos no
// pueden acabar en otra cuenta (devuelve 0 y no mueve nada).
export async function mergeGuestInto(guestId: string, userId: string): Promise<number> {
  if (guestId === userId) return 0;
  const moved = await prisma.$transaction(async (tx) => {
    await lockUser(tx, guestId);
    const guest = await tx.user.findUnique({ where: { id: guestId }, select: { isGuest: true } });
    const target = await tx.user.findUnique({ where: { id: userId }, select: { isGuest: true } });
    if (!guest?.isGuest || !target || target.isGuest) return 0;

    const maps = await tx.clan.updateMany({ where: { createdById: guestId }, data: { createdById: userId } });

    // Membresías: si la cuenta real ya estaba en ese mapa, se queda la de más permiso. En
    // los mapas del invitado es siempre la suya, la de dueño, que no depende de un enlace.
    const rank = (m: { appRole: AppRole | null }) => (m.appRole ? ROLE_HIERARCHY[m.appRole] : 0);
    const memberships = await tx.clanMember.findMany({ where: { userId: guestId } });
    for (const m of memberships) {
      const exists = await tx.clanMember.findUnique({ where: { userId_clanId: { userId, clanId: m.clanId } } });
      if (exists) await tx.clanMember.delete({ where: { id: rank(m) > rank(exists) ? exists.id : m.id } });
      if (!exists || rank(m) > rank(exists)) await tx.clanMember.update({ where: { id: m.id }, data: { userId } });
    }

    // Cambiar de dueño no cambia el contenido: con SQL directo `updatedAt` se queda como estaba y vale lo
    // que el móvil tenga sin subir (Prisma le pondría la fecha de ahora).
    await tx.$executeRaw`UPDATE "Route" SET "createdById" = ${userId} WHERE "createdById" = ${guestId}`;
    await tx.$executeRaw`UPDATE "Route" SET "disabledById" = ${userId} WHERE "disabledById" = ${guestId}`;
    await tx.$executeRaw`UPDATE "RouteHop" SET "statusSetById" = ${userId} WHERE "statusSetById" = ${guestId}`;
    await tx.auditLog.updateMany({ where: { userId: guestId }, data: { userId } });
    // Al final, para cubrir también una solicitud que llegue mientras se fusiona:
    // lanzar deshace todo lo movido.
    if (await tx.accountDeletionRequest.findUnique({ where: { pendingKey: guestId }, select: { id: true } })) throw new MergeBlockedByDeletion();
    await tx.user.delete({ where: { id: guestId } });
    return maps.count;
  }).catch((err) => {
    if (err instanceof MergeBlockedByDeletion) return 0;
    throw err;
  });
  invalidateRoleCache(userId);
  return moved;
}

// Borra invitados sin actividad. Actividad = lastSeenAt, que se refresca al usar
// la app o la web (touchGuest; en la web, desde requireRole) y también cuando otras
// personas abren o cambian un mapa suyo (touchMapOwner). Además cuenta una ruta de
// sus mapas tocada en ese plazo o una línea de auditoría (las rutas caducadas se
// barren a los 7 días).
// Un invitado SÍ puede haber entrado en mapas de otros (por enlace): se borra con
// el mismo borrado que una cuenta normal. Los que tienen una solicitud de borrado
// pendiente no se tocan: su borrado pasa por la ejecución manual. Un fallo con uno
// no para a los demás (se reintenta en la pasada siguiente). La lista se hace de una vez,
// así que cada cuenta se vuelve a comprobar, ya reservada, justo antes de borrarla: si
// alguien ha usado sus mapas entretanto, se queda. Devuelve cuántos se han purgado.
export async function purgeIdleGuests(now = Date.now()): Promise<number> {
  const cutoff = new Date(now - GUEST_IDLE_MS);
  const isIdle: Prisma.UserWhereInput = {
    isGuest: true,
    OR: [{ lastSeenAt: { lt: cutoff } }, { lastSeenAt: null, createdAt: { lt: cutoff } }],
    clansCreated: { none: { OR: [
      { routes: { some: { OR: [{ updatedAt: { gte: cutoff } }, { hops: { some: { updatedAt: { gte: cutoff } } } }] } } },
      { auditLogs: { some: { createdAt: { gte: cutoff } } } },
    ] } },
  };
  const idle = await prisma.user.findMany({
    where: {
      ...isIdle,
      id: { notIn: (await prisma.accountDeletionRequest.findMany({ where: { status: "PENDING", isGuest: true }, select: { userId: true } }))
        .map((r) => r.userId).filter((id): id is string => id !== null) },
    },
    select: { id: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 200,
  });
  let purged = 0;
  for (const { id } of idle) {
    try {
      const r = await prisma.$transaction(async (tx) => {
        await lockUser(tx, id);
        const still = await tx.user.findFirst({ where: { ...isIdle, id }, select: { id: true } });
        if (!still || await hasPendingDeletion(tx, id)) return null;
        return deleteAccount(tx, id);
      }, { maxWait: 10_000, timeout: 120_000 });
      if (!r) continue;
      await restampAfterCommit(prisma, r);
      purged++;
    } catch (err) {
      logger.warn({ err, guestId: id }, "guest purge failed for one guest");
    }
  }
  return purged;
}

// Limpieza de las solicitudes de borrado cerradas hace más de 7 meses. Vive
// aquí para que register() no gane otro import dinámico.
export function scrubDeletionRecords(now?: Date): Promise<number> {
  return scrubClosedRequests(prisma, now);
}
