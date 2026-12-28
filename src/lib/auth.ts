import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { cookies } from "next/headers";
import { authConfig } from "@/lib/auth.config";
import { createGuestUser, CLAIM_COOKIE, verifyClaim, mergeGuestInto } from "@/lib/guest";
import { createLimiter, consumeToken } from "@/lib/rate-limit";
import { clientIp, ipGroup } from "@/lib/client-ip";
import { prisma } from "@/lib/prisma";
import { fetchUserClans } from "@/lib/vigil-bot-client";
import { logger } from "@/lib/logger";
import { discordMembership } from "@/lib/permissions";

// Altas de invitado por red (IPv6 por /64): suficiente para quien juega desde varios
// navegadores, corta a quien intente llenar la BD de cuentas vacías.
const guestLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: 5 });

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    ...authConfig.providers,
    // Invitado: sin credenciales. Cada llamada crea una cuenta nueva.
    Credentials({
      id: "guest",
      name: "Guest",
      credentials: {},
      async authorize(_credentials, request) {
        // IP real tras Cloudflare → Traefik (clientIp); X-Forwarded-For trae
        // el borde, común a muchos clientes.
        const ip = request?.headers ? clientIp(request) : "unknown";
        if (!consumeToken(guestLimiter, ipGroup(ip)).ok) return null;
        const u = await createGuestUser();
        return { id: u.id, name: u.discordUsername };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,

    async signIn({ user, profile, account }) {
      if (account?.provider === "guest") return true;
      if (account?.provider !== "discord") return false;
      const discordId = account.providerAccountId;
      const username = (profile as { username?: string })?.username ?? user.name ?? "unknown";
      const avatar = (profile as { avatar?: string })?.avatar ?? null;
      const globalNickname = (profile as { global_name?: string })?.global_name ?? null;

      const saved = await prisma.user.upsert({
        where: { discordId },
        create: {
          discordId,
          discordUsername: username,
          discordAvatar: avatar,
          globalNickname,
          email: user.email ?? `${discordId}@discord.local`,
          image: user.image ?? null,
        },
        update: {
          discordUsername: username,
          discordAvatar: avatar,
          globalNickname,
          email: user.email ?? `${discordId}@discord.local`,
          image: user.image ?? null,
        },
      });

      // Desde una sesión de invitado (cookie firmada puesta por /api/guest/claim) se
      // pasan antes sus mapas. Si no se puede, no se cambia de cuenta: la sesión de
      // invitado, que es la que los ve, sigue abierta y se puede reintentar.
      try {
        const jar = await cookies();
        const guestId = verifyClaim(jar.get(CLAIM_COOKIE)?.value);
        if (guestId) {
          const moved = await mergeGuestInto(guestId, saved.id);
          logger.info({ moved }, "guest merged into discord account");
          jar.delete(CLAIM_COOKIE);
        }
      } catch (err) {
        logger.warn({ err }, "guest merge failed; staying in the guest session");
        return "/dashboard?guest=keep-failed";
      }
      return true;
    },

    async jwt({ token, account, user, trigger }) {
      if (account?.provider === "guest") {
        token.id = user.id;
        token.guest = true;
        delete token.discordId;
        return token;
      }
      if (token.guest) return token;
      if (account?.provider === "discord") {
        token.discordId = account.providerAccountId;
        token.guest = false;
      }
      if (!token.discordId && typeof token.sub === "string") {
        token.discordId = token.sub;
      }
      if (!token.id && token.discordId) {
        const u = await prisma.user.findUnique({ where: { discordId: token.discordId as string } });
        if (u) {
          token.id = u.id;
        }
      }

      if (trigger === "signIn" && token.discordId) {
        try {
          const clans = await fetchUserClans(token.discordId as string);
          for (const c of clans) {
            const clan = await prisma.clan.findUnique({
              where: { discordGuildId: c.guildId },
              select: { id: true, createdById: true, roleMappings: { select: { discordRoleId: true, appRole: true } } },
            });
            if (!clan || typeof token.id !== "string") continue;
            // Creador del clan siempre ADMIN de ese clan (ver permissions.ts).
            const { appRole, roleSource } = discordMembership(clan.createdById === token.id, c.discordRoleIds, clan.roleMappings);
            await prisma.clanMember.upsert({
              where: { userId_clanId: { userId: token.id, clanId: clan.id } },
              create: {
                userId: token.id,
                clanId: clan.id,
                appRole,
                roleSource,
                lastSyncAt: new Date(),
              },
              update: {
                appRole,
                roleSource,
                lastSyncAt: new Date(),
              },
            });
          }
        } catch (err) {
          logger.warn({ err }, "vigil bot unavailable during signIn; user logged in without clan sync");
        }
      }

      return token;
    },

    // session callback vive en auth.config.ts (Edge-safe) y se hereda
    // aquí via ...authConfig.callbacks.
  },
});
