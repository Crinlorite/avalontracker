// Cuenta fantasma «usuario eliminado»: hereda, sin nombre, lo que se queda al borrar una cuenta.
// Nunca inicia sesión: su discordId no es un snowflake.
import type { Prisma } from "../../generated/prisma/client";

export const DELETED_USER_DISCORD_ID = "deleted-user";

/** La cuenta fantasma; la crea si no existe. */
export async function ensureGhost(db: Prisma.TransactionClient): Promise<{ id: string }> {
  return db.user.upsert({
    where: { discordId: DELETED_USER_DISCORD_ID },
    create: { discordId: DELETED_USER_DISCORD_ID, discordUsername: "deleted-user", displayName: "Deleted user", email: "deleted-user@avalontracker.invalid" },
    update: {},
    select: { id: true },
  });
}

/** Ruta borrada con una cuenta: en la papelera y a nombre de la fantasma (las dos cosas a la vez). */
export const ERASED_ROUTE: Prisma.RouteWhereInput = { deletedAt: { not: null }, createdBy: { discordId: DELETED_USER_DISCORD_ID } };

export function isErasedRoute(r: { deletedAt: Date | null; createdBy: { discordId: string } }): boolean {
  return r.deletedAt !== null && r.createdBy.discordId === DELETED_USER_DISCORD_ID;
}
