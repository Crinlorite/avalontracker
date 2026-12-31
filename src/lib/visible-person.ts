import type { AppRole } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type DiscordFields = { displayName: string | null; discordUsername: string; globalNickname: string | null; discordAvatar?: string | null };

// A un mapa personal se entra por un enlace que puede acabar en manos de cualquiera: quien entra así
// ve de los demás solo el nombre visible que eligieron, no su cuenta de Discord. El dueño (el único
// ADMIN de un mapa personal) sí ve quién ha entrado. En los clanes de Discord ya se conocen.
export async function hidesDiscord(clanId: string, viewerRole: AppRole): Promise<boolean> {
  if (viewerRole === "ADMIN") return false;
  const clan = await prisma.clan.findUnique({ where: { id: clanId }, select: { kind: true } });
  return clan?.kind !== "DISCORD";
}

/** La misma persona sin nada de su cuenta de Discord. Sin nombre visible queda vacía: la interfaz pone «Miembro». */
export function withoutDiscord<T extends DiscordFields>(user: T): T {
  return { ...user, discordUsername: "", globalNickname: null, ...("discordAvatar" in user ? { discordAvatar: null } : {}) };
}

/** Nombre que se enseña; vacío si no hay ninguno que se pueda enseñar. */
export function visibleName(u: DiscordFields): string {
  return u.displayName ?? u.globalNickname ?? u.discordUsername;
}
