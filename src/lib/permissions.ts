import type { AppRole, ClanRoleMapping, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { LRUCache } from "lru-cache";
import { touchIfGuest, touchMapOwner } from "@/lib/guest-activity";
// Note: vigil-bot-client is loaded dynamically inside getUserRoleInClan so
// this module can be imported (e.g. for pure helpers like hasMinRole /
// resolveAppRole / ROLE_HIERARCHY) before Phase 3 creates that file. The
// type-only reference below keeps the TS signature intact.
import type { fetchUserRoleFromBot as FetchUserRoleFromBot } from "@/lib/vigil-bot-client";

export const ROLE_HIERARCHY: Record<AppRole, number> = {
  VIEWER: 1,
  CONTRIBUTOR: 2,
  EDITOR: 3,
  ADMIN: 4,
};

export function resolveAppRole(
  userDiscordRoleIds: string[],
  mappings: Pick<ClanRoleMapping, "discordRoleId" | "appRole">[]
): AppRole | null {
  const matched = mappings
    .filter((m) => userDiscordRoleIds.includes(m.discordRoleId))
    .map((m) => m.appRole);

  if (matched.length === 0) return null;

  return matched.reduce((max, r) =>
    ROLE_HIERARCHY[r] > ROLE_HIERARCHY[max] ? r : max
  );
}

export function hasMinRole(userRole: AppRole | null, minRole: AppRole): boolean {
  if (!userRole) return false;
  return ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[minRole];
}

// Rol y procedencia que se guardan en ClanMember para un clan de Discord. La
// procedencia lleva los roles de Discord de la persona: con ellos se vuelve a
// calcular el rol si el bot no responde.
export function discordMembership(
  isCreator: boolean,
  discordRoleIds: string[],
  mappings: Pick<ClanRoleMapping, "discordRoleId" | "appRole">[]
): { appRole: AppRole | null; roleSource: string | null } {
  if (isCreator) return { appRole: "ADMIN", roleSource: "creator:permanent" };
  const appRole = resolveAppRole(discordRoleIds, mappings);
  return { appRole, roleSource: appRole ? `discord:${discordRoleIds.join(",")}` : null };
}

const UNMAPPED = "unmapped:";

function discordRoleIdsOf(roleSource: string | null): string[] {
  return roleSource?.startsWith("discord:") ? roleSource.slice("discord:".length).split(",") : [];
}

type CachedRole = {
  appRole: AppRole | null;
  stale: boolean;
  syncedAt: Date;
  error?: "BOT_NOT_IN_GUILD";
};

const ROLE_CACHE_TTL_MS = 30 * 60 * 1000;
const roleCache = new LRUCache<string, CachedRole>({
  max: 5000,
  ttl: ROLE_CACHE_TTL_MS,
});

function cacheKey(userId: string, clanId: string): string {
  return `${userId}:${clanId}`;
}

export function invalidateRoleCache(userId: string, clanId?: string): void {
  if (clanId) {
    roleCache.delete(cacheKey(userId, clanId));
    return;
  }
  for (const key of roleCache.keys()) {
    if (key.startsWith(`${userId}:`)) roleCache.delete(key);
  }
}

// Tras cambios que afectan a todo el clan (p. ej. convertir un mapa
// personal en clan de Discord) se tira la caché de todos sus miembros.
export function invalidateClanRoleCache(clanId: string): void {
  for (const key of roleCache.keys()) {
    if (key.endsWith(`:${clanId}`)) roleCache.delete(key);
  }
}

// Los roles guardados de un clan se escriben de uno en uno: quien lee los mapeos para guardar
// un rol y quien los cambia no se cruzan. La caché se llena con el cerrojo puesto.
function withRoleLock<T>(clanId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`roles:${clanId}`}, 0))`;
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

// Guarda el rol que sale de los roles de Discord de una persona (`null`: ya no está en el
// servidor) con los mapeos de este momento. `askedAt` es cuándo se preguntó: si mientras tanto
// se ha guardado algo más reciente, vale aquello.
export async function saveDiscordMembership(clanId: string, userId: string, isCreator: boolean, discordRoleIds: string[] | null, askedAt: Date): Promise<CachedRole> {
  return withRoleLock(clanId, async (tx) => {
    const where = { userId_clanId: { userId, clanId } };
    const saved = await tx.clanMember.findUnique({ where, select: { appRole: true, lastSyncAt: true } });
    let role: CachedRole;
    if (!isCreator && saved?.lastSyncAt && saved.lastSyncAt > askedAt) {
      role = { appRole: saved.appRole, stale: false, syncedAt: saved.lastSyncAt };
    } else {
      const mappings = await tx.clanRoleMapping.findMany({ where: { clanId }, select: { discordRoleId: true, appRole: true } });
      const data = { ...discordMembership(isCreator, discordRoleIds ?? [], mappings), lastSyncAt: askedAt };
      if (discordRoleIds) await tx.clanMember.upsert({ where, create: { userId, clanId, ...data }, update: data });
      else await tx.clanMember.updateMany({ where: { userId, clanId }, data });
      role = { appRole: data.appRole, stale: false, syncedAt: askedAt };
    }
    roleCache.set(cacheKey(userId, clanId), role);
    return role;
  });
}

// Tras cambiar los mapeos: los listados leen el rol guardado, así que se vuelve a calcular con
// los roles de Discord que ya se conocen. Los accesos que no salen de un mapeo no se tocan.
// Quien se queda sin rol conserva los suyos con `unmapped:`, y lo recupera si el mapeo vuelve.
export async function applyRoleMappings(clanId: string): Promise<void> {
  await withRoleLock(clanId, async (tx) => {
    const mappings = await tx.clanRoleMapping.findMany({ where: { clanId }, select: { discordRoleId: true, appRole: true } });
    const mapped = { clanId, OR: [{ appRole: { not: null }, roleSource: { startsWith: "discord:" } }, { roleSource: { startsWith: UNMAPPED } }] };
    const sources = await tx.clanMember.findMany({ where: mapped, distinct: ["roleSource"], select: { roleSource: true } });
    for (const { roleSource } of sources) {
      const ids = roleSource!.slice(roleSource!.indexOf(":") + 1);
      const appRole = resolveAppRole(ids.split(","), mappings);
      await tx.clanMember.updateMany({ where: { AND: [mapped, { roleSource }] }, data: { appRole, roleSource: `${appRole ? "discord:" : UNMAPPED}${ids}` } });
    }
  });
  invalidateClanRoleCache(clanId);
}

// Del resto de quienes no tienen rol no se guardan los de Discord: se preguntan al bot, uno a
// uno. Un fallo suelto se reintenta; si el bot sigue sin contestar, se deja.
export async function refreshMembersWithoutRole(clanId: string, retryMs = [500, 2_000]): Promise<void> {
  const members = await prisma.clanMember.findMany({ where: { clanId, appRole: null, user: { isGuest: false } }, select: { userId: true } });
  for (const { userId } of members) {
    let { stale } = await getUserRoleInClan(userId, clanId);
    for (const ms of retryMs) {
      if (!stale) break;
      await new Promise((r) => setTimeout(r, ms));
      ({ stale } = await getUserRoleInClan(userId, clanId));
    }
    if (stale) return;
  }
}

export async function getUserRoleInClan(
  userId: string,
  clanId: string
): Promise<CachedRole> {
  const key = cacheKey(userId, clanId);
  const hit = roleCache.get(key);
  if (hit) return hit;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { discordId: true, isGuest: true },
  });
  const clan = await prisma.clan.findUnique({
    where: { id: clanId },
    select: { kind: true, discordGuildId: true, createdById: true },
  });
  if (!user || !clan) {
    const miss: CachedRole = { appRole: null, stale: false, syncedAt: new Date() };
    roleCache.set(key, miss);
    return miss;
  }

  // Mapa personal: no hay Discord ni Vigil. Su creador es ADMIN; nadie
  // más tiene acceso salvo una membresía explícita en ClanMember.
  if (clan.kind === "PERSONAL" || !clan.discordGuildId) {
    let appRole: AppRole | null = null;
    if (clan.createdById === userId) appRole = "ADMIN";
    else {
      const m = await prisma.clanMember.findUnique({
        where: { userId_clanId: { userId, clanId } },
        select: { appRole: true },
      });
      appRole = m?.appRole ?? null;
    }
    const personal: CachedRole = { appRole, stale: false, syncedAt: new Date() };
    roleCache.set(key, personal);
    return personal;
  }

  // Un invitado no tiene cuenta de Discord: nunca es miembro de un clan
  // de Discord (y su discordId sintético no se manda al bot).
  if (user.isGuest) {
    const none: CachedRole = { appRole: null, stale: false, syncedAt: new Date() };
    roleCache.set(key, none);
    return none;
  }
  const guildId = clan.discordGuildId;

  // El creador del clan siempre es ADMIN — el bot no puede degradarlo
  // aunque sus roles Discord estén mapeados a otra cosa. Evita el caso
  // donde un master con todos los roles se demota al mapear primero
  // los roles de abajo.
  const isCreator = clan.createdById === userId;
  const askedAt = new Date();

  try {
    const { fetchUserRoleFromBot } = (await import(
      "@/lib/vigil-bot-client"
    )) as { fetchUserRoleFromBot: typeof FetchUserRoleFromBot };
    const botResult = await fetchUserRoleFromBot(guildId, user.discordId);

    // El bot dice qué roles tiene la persona; qué valen aquí se calcula con los
    // mapeos de la base. En un clan de Discord el acceso sale solo de ahí, salvo
    // el de quien lo creó.
    return await saveDiscordMembership(clanId, userId, isCreator, botResult.discordRoleIds, askedAt);
  } catch (err) {
    // Bot unreachable. El creator del clan se reconoce como ADMIN
    // SIN marcarlo stale: su rol es intrínseco a la fila de Clan
    // (createdById), no depende de roles de Discord, así que no
    // tiene sentido bloquearle WRITE cuando el bot está caído.
    if (isCreator) {
      const owner: CachedRole = {
        appRole: "ADMIN",
        stale: false,
        syncedAt: new Date(),
      };
      roleCache.set(key, owner);
      return owner;
    }
    // Bot está vivo pero NO es miembro de la guild Discord del clan.
    // Permanente — esperar no lo arregla, hay que invitar el bot. Lo
    // surfaceamos como error explícito en vez de stale para que el API
    // devuelva 412 con CTA "Invita el bot" en lugar del 503 ambiguo.
    const errCode = (err as { code?: string })?.code;
    // La persona ya no está en el servidor: el rol guardado se vacía, igual que
    // con el webhook de salida.
    if (errCode === "VIGIL_MEMBER_NOT_FOUND") {
      return await saveDiscordMembership(clanId, userId, false, null, askedAt);
    }
    if (errCode === "VIGIL_BOT_NOT_IN_GUILD") {
      const notInGuild: CachedRole = {
        appRole: null,
        stale: false,
        syncedAt: new Date(),
        error: "BOT_NOT_IN_GUILD",
      };
      roleCache.set(key, notInGuild);
      return notInGuild;
    }
    // Valen sus últimos roles de Discord conocidos con los mapeos de ahora. Sin rol
    // guardado (nunca lo tuvo, o salió del servidor) no hay acceso.
    const fallback = await prisma.clanMember.findUnique({
      where: { userId_clanId: { userId, clanId } },
      select: { appRole: true, roleSource: true, lastSyncAt: true },
    });
    const mappings = await prisma.clanRoleMapping.findMany({ where: { clanId }, select: { discordRoleId: true, appRole: true } });
    const stale: CachedRole = {
      appRole: fallback?.appRole ? resolveAppRole(discordRoleIdsOf(fallback.roleSource), mappings) : null,
      stale: true,
      syncedAt: fallback?.lastSyncAt ?? new Date(0),
    };
    return stale;
  }
}

export class PermissionError extends Error {
  constructor(
    public code:
      | "UNAUTHORIZED"
      | "NOT_MEMBER"
      | "INSUFFICIENT_ROLE"
      | "BOT_NOT_IN_GUILD"
      | "STALE_DEPENDENCY",
    public status: number,
    public extra?: Record<string, unknown>
  ) {
    super(code);
  }
}

// Mensaje human-readable derivado del code. Antes todas las rutas
// devolvían "Sin permisos" para cualquier fallo, lo que hacía
// imposible diagnosticar (NOT_MEMBER vs BOT_NOT_IN_GUILD vs
// STALE_DEPENDENCY se ven idénticos al usuario). Cada code tiene
// ahora su propio CTA.
export function permissionErrorMessage(e: PermissionError): string {
  switch (e.code) {
    case "UNAUTHORIZED":
      return "Sesión no válida — vuelve a iniciar sesión";
    case "NOT_MEMBER":
      return "No tienes rol asignado en este clan. Pide al admin que mapee tu rol de Discord en Ajustes → Roles";
    case "INSUFFICIENT_ROLE": {
      const have = (e.extra?.have as string | undefined) ?? "VIEWER";
      const required = (e.extra?.required as string | undefined) ?? "superior";
      return `Tu rol (${have}) no permite esta acción — necesitas ${required} o superior`;
    }
    case "BOT_NOT_IN_GUILD":
      return "El bot Vigil no está en el servidor de Discord del clan. El admin del clan tiene que invitarlo desde el botón en la landing";
    case "STALE_DEPENDENCY":
      return "El bot Vigil está caído y tu rol no se ha podido refrescar. Reintenta en unos minutos";
  }
}

// Stale-write grace: cuando Vigil Bot está caído usamos el último rol
// sincronizado como respaldo. Aceptamos WRITES si el sync es < 24h
// (suficiente para sobrevivir caídas transitorias del bot sin abrir
// peligrosamente la ventana de "rol revocado y nadie lo sabe"). Si el
// usuario fue degradado en Discord, el webhook ROLE_CHANGE de Vigil
// ya invalida la caché en cuanto el bot vuelve a estar online.
const STALE_WRITE_GRACE_MS = 24 * 60 * 60 * 1000;

// Enforce RBAC: el user debe tener al menos `minRole` EN ESTE clan.
// Los roles están scoped al clan; no hay autoridad global que pase
// por encima.
export async function requireRole(
  userId: string,
  clanId: string,
  minRole: AppRole,
  method: "GET" | "WRITE"
): Promise<{ role: AppRole; stale: boolean }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isGuest: true, lastSeenAt: true },
  });
  if (!user) throw new PermissionError("UNAUTHORIZED", 401);
  // Toda petición sobre un mapa cuenta como uso (la purga borra a los 30 días sin él):
  // para quien la hace y, si tiene acceso, para quien creó el mapa (al final).
  await touchIfGuest(user);

  const current = await getUserRoleInClan(userId, clanId);
  // Surfacear primero el error de setup permanente para que el frontend
  // muestre CTA "Invita el bot" — sin esto cae en NOT_MEMBER y suena a
  // problema del usuario cuando es de configuración del clan.
  if (current.error === "BOT_NOT_IN_GUILD") {
    throw new PermissionError("BOT_NOT_IN_GUILD", 412, {
      reason: "vigil_bot_not_in_guild",
    });
  }
  if (!current.appRole) throw new PermissionError("NOT_MEMBER", 403, { clanId });
  if (!hasMinRole(current.appRole, minRole)) {
    throw new PermissionError("INSUFFICIENT_ROLE", 403, {
      required: minRole,
      have: current.appRole,
    });
  }
  // Stale + WRITE: solo bloqueamos si la caché de rol es antigua. Con un
  // sync reciente (<24h) confiamos en el último estado conocido — los
  // webhooks de Vigil Bot mantienen la caché al día en operación normal.
  if (current.stale && method === "WRITE") {
    const ageMs = Date.now() - current.syncedAt.getTime();
    if (ageMs > STALE_WRITE_GRACE_MS) {
      throw new PermissionError("STALE_DEPENDENCY", 503, {
        reason: "vigil_bot_unreachable",
        lastSyncAt: current.syncedAt.toISOString(),
      });
    }
  }
  await touchMapOwner(clanId);
  return { role: current.appRole, stale: current.stale };
}

export async function isClanMember(userId: string, clanId: string): Promise<boolean> {
  const role = await getUserRoleInClan(userId, clanId);
  return role.appRole !== null && !role.stale;
}
