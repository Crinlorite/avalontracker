// Escenario común de las pruebas de borrado de cuenta: Ana (la que se borra) y Bea.
type Db = typeof import("@/lib/prisma").prisma;

let seq = 0;
export const snowflake = () => String(BigInt("710000000000000000") + BigInt(++seq));

export async function discordUser(db: Db, name: string, email?: string) {
  const discordId = snowflake();
  return db.user.create({ data: { discordId, discordUsername: `${name}_${seq}`, displayName: `${name} visible`, email: email ?? `${discordId}@discord.local` } });
}

export async function zones(db: Db) {
  return Promise.all(["Casitos-Atinaum", "Hiles-Izizaum", "Coros-Atinaum"].map((name) =>
    db.zone.upsert({ where: { name }, create: { name, type: "AVALON", tier: 6 }, update: {} })));
}

type RouteExtra = { notes?: string; disabledById?: string; hopNote?: string; hopSetById?: string };
// Ruta de dos saltos (Casitos → Hiles → Coros). `hopNote`/`hopSetById` van en el primero.
export async function route(db: Db, clanId: string, createdById: string, x: RouteExtra = {}) {
  const [a, b, c] = await zones(db);
  return db.route.create({
    data: {
      clanId, createdById, notes: x.notes ?? null,
      ...(x.disabledById ? { status: "DISABLED" as const, disabledById: x.disabledById, disabledAt: new Date() } : {}),
      hops: { create: [
        { order: 0, fromZoneId: a.id, toZoneId: b.id, portalSize: 7, expiresAt: new Date(Date.now() + 3600e3), statusNote: x.hopNote ?? null, statusSetById: x.hopSetById ?? null, ...(x.hopSetById ? { status: "COLLAPSED" as const, statusSetAt: new Date() } : {}) },
        { order: 1, fromZoneId: b.id, toZoneId: c.id, portalSize: 20, expiresAt: new Date(Date.now() + 7200e3) },
      ] },
    },
    include: { hops: { orderBy: { order: "asc" } } },
  });
}

export async function personalMap(db: Db, ownerId: string) {
  const clan = await db.clan.create({ data: { name: `personal-${snowflake()}`, kind: "PERSONAL", createdById: ownerId } });
  await db.clanMember.create({ data: { userId: ownerId, clanId: clan.id, appRole: "ADMIN", roleSource: "personal:owner" } });
  return clan;
}

// `userId` entra en el mapa por un enlace de edición creado por `ownerId`.
export async function joinByLink(db: Db, clanId: string, ownerId: string, userId: string) {
  const share = await db.mapShare.create({ data: { clanId, role: "EDITOR", tokenHash: `s-${snowflake()}`, createdById: ownerId } });
  await db.clanMember.create({ data: { userId, clanId, appRole: "EDITOR", roleSource: `share:${share.id}` } });
  return share;
}

export async function scenario(db: Db) {
  const ana = await discordUser(db, "ana", `ana${seq}@correo.test`); // con correo real
  const bea = await discordUser(db, "bea");
  await db.deviceToken.create({ data: { userId: ana.id, name: "Pixel", tokenHash: `h-${ana.id}` } });
  await db.deviceToken.create({ data: { userId: bea.id, name: "iPhone", tokenHash: `h-${bea.id}` } });
  // Mapa personal de Ana; Bea entró por enlace y añadió una ruta.
  const personal = await personalMap(db, ana.id);
  await joinByLink(db, personal.id, ana.id, bea.id);
  const bInPersonal = await route(db, personal.id, bea.id, { notes: "ruta de Bea en el mapa de Ana" });
  // Clan de Discord creado por Ana, donde las dos aportan.
  const guild = await db.clan.create({ data: { name: `guild-${snowflake()}`, kind: "DISCORD", discordGuildId: snowflake(), createdById: ana.id, anchorNotes: "gankers en la puerta", anchorNotesAt: new Date() } });
  for (const u of [ana, bea]) await db.clanMember.create({ data: { userId: u.id, clanId: guild.id, appRole: "EDITOR", roleSource: "test" } });
  const aInGuild = await route(db, guild.id, ana.id, { notes: "ruta de Ana", hopNote: "ojo aquí", hopSetById: ana.id });
  const bNoted = await route(db, guild.id, bea.id, { notes: "cuidado con el gank", hopNote: "colapsado", hopSetById: ana.id }); // nota y marca de Ana
  const bDisabled = await route(db, guild.id, bea.id, { disabledById: ana.id });                                                   // la desactivó Ana
  const bOwn = await route(db, guild.id, bea.id, { notes: "nota de Bea", hopNote: "nota de Bea en el salto", hopSetById: bea.id }); // nada de Ana
  await db.auditLog.createMany({ data: [
    { clanId: guild.id, userId: ana.id, action: "ROUTE_CREATE", targetId: aInGuild.id, details: { hopCount: 2 } },
    { clanId: guild.id, userId: ana.id, action: "ROUTE_UPDATE", targetId: bNoted.id, details: { notes: "cuidado con el gank" } },
    { clanId: guild.id, userId: ana.id, action: "HOP_STATUS_CHANGED", targetId: String(bNoted.hops[0].id), details: { status: "COLLAPSED", statusNote: "colapsado" } },
    { clanId: guild.id, userId: ana.id, action: "ROUTE_DISABLE", targetId: bDisabled.id, details: { status: "DISABLED" } },
    { clanId: guild.id, userId: ana.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "DANGER", notesLength: 20 } },
    { clanId: guild.id, userId: bea.id, action: "ROUTE_UPDATE", targetId: bOwn.id, details: { notes: "nota de Bea" } },
  ] });
  // Mapa personal de Bea: Ana entró por enlace y creó una ruta.
  const beaMap = await personalMap(db, bea.id);
  await joinByLink(db, beaMap.id, bea.id, ana.id);
  const aInBeaMap = await route(db, beaMap.id, ana.id, { notes: "atajo" });
  return { ana, bea, personal, bInPersonal, guild, aInGuild, bNoted, bDisabled, bOwn, beaMap, aInBeaMap };
}
