// Borrado de una cuenta: qué se borra, qué se queda sin nombre y qué no se toca.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { scenario, discordUser, joinByLink } from "./deletion-fixtures";

const session = { current: null as null | { user: { id: string } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let del: typeof import("@/lib/account-deletion/delete-account");
let ghostMod: typeof import("@/lib/account-deletion/ghost");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  del = await import("@/lib/account-deletion/delete-account");
  ghostMod = await import("@/lib/account-deletion/ghost");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

async function erase(userId: string) {
  const r = await prisma.$transaction((tx) => del.deleteAccount(tx, userId), { maxWait: 10_000, timeout: 120_000 });
  return { ...r, stamp: await del.restampAfterCommit(prisma, r) };
}
const ghost = () => prisma.user.findUniqueOrThrow({ where: { discordId: ghostMod.DELETED_USER_DISCORD_ID } });
const routeOf = (id: string) => prisma.route.findUniqueOrThrow({ where: { id }, include: { hops: { orderBy: { order: "asc" } } } });

describe("la nota de un portal es de quien la escribió la última vez", () => {
  it("Ana lo marca y Bea cambia solo el texto (app y web): al borrar a Ana la nota de Bea se queda", async () => {
    const { applyChanges } = await import("@/lib/sync");
    const s = await scenario(prisma);
    const zone = (id: number) => prisma.zone.findUniqueOrThrow({ where: { id } });
    const h = s.bNoted.hops[0]; // «colapsado», marcado por Ana
    const res = await applyChanges(s.guild.id, s.bea.id, { routes: [], hops: [{
      routeId: s.bNoted.id, fromZone: (await zone(h.fromZoneId)).name, toZone: (await zone(h.toZoneId)).name, order: h.order, portalSize: 7,
      expiresAt: h.expiresAt.toISOString(), status: "COLLAPSED", statusNote: "nota nueva de Bea", baseUpdatedAt: h.updatedAt.toISOString(),
    }] }, "EDITOR");
    expect(res.applied).toHaveLength(1);
    await erase(s.ana.id);
    expect((await routeOf(s.bNoted.id)).hops[0]).toMatchObject({ statusNote: "nota nueva de Bea", status: "COLLAPSED", statusSetById: s.bea.id });
  });
});

describe("lo escrito desde el móvil en rutas de otros", () => {
  it("la nota de la ruta y las de los portales, nuevos o no, se vacían; las que ya ha escrito otra persona se quedan", async () => {
    const { applyChanges } = await import("@/lib/sync"); const { route } = await import("./deletion-fixtures");
    const s = await scenario(prisma); const [a, b, c] = ["Casitos-Atinaum", "Hiles-Izizaum", "Coros-Atinaum"];
    const mine = await route(prisma, s.guild.id, s.bea.id, { notes: "de Bea" }); const kept = await route(prisma, s.guild.id, s.bea.id);
    const hop = (routeId: string, fromZone: string, toZone: string, x: object) => ({ routeId, fromZone, toZone, order: 0, portalSize: 7 as const, expiresAt: new Date(Date.now() + 3600e3).toISOString(), status: "ACTIVE" as const, ...x });
    const push = async (userId: string, batch: { routes?: object[]; hops?: object[] }) =>
      expect((await applyChanges(s.guild.id, userId, { routes: [], hops: [], ...batch } as never, "EDITOR")).rejected).toHaveLength(0);
    await push(s.ana.id, {
      routes: [{ id: mine.id, notes: "de Ana", baseUpdatedAt: mine.updatedAt.toISOString() }, { id: kept.id, notes: "también de Ana", baseUpdatedAt: kept.updatedAt.toISOString() }],
      hops: [hop(mine.id, c, a, { statusNote: "portal nuevo de Ana" }), hop(mine.id, a, b, { statusNote: "visto por Ana", baseUpdatedAt: mine.hops[0].updatedAt.toISOString() })],
    });
    expect((await prisma.routeHop.findFirstOrThrow({ where: { routeId: mine.id, statusNote: "portal nuevo de Ana" } })).statusSetById).toBe(s.ana.id);
    // Bea cambia solo el estado de un portal (la nota sigue siendo de Ana) y la nota de la otra ruta.
    const ab = await prisma.routeHop.findUniqueOrThrow({ where: { id: mine.hops[0].id } }); const k = await prisma.route.findUniqueOrThrow({ where: { id: kept.id } });
    await push(s.bea.id, {
      routes: [{ id: kept.id, notes: "ahora de Bea", baseUpdatedAt: k.updatedAt.toISOString() }],
      hops: [hop(mine.id, a, b, { status: "WATCHED", statusNote: "visto por Ana", baseUpdatedAt: ab.updatedAt.toISOString() })],
    });
    await erase(s.ana.id);
    const after = await routeOf(mine.id);
    expect(after.notes).toBeNull(); expect(after.hops).toHaveLength(3); expect(after.hops.map((h) => h.statusNote)).toEqual([null, null, null]);
    expect((await routeOf(kept.id)).notes).toBe("ahora de Bea");
  });

  it("un texto que otra persona cambia y vuelve a escribir igual es de esa persona; mandarlo sin cambiarlo no lo hace suyo", async () => {
    const { applyChanges } = await import("@/lib/sync"); const { route } = await import("./deletion-fixtures"); const { PATCH } = await import("@/app/api/clans/[clanId]/routes/[routeId]/route");
    const s = await scenario(prisma); const r = await route(prisma, s.guild.id, s.bea.id, { notes: "de Bea" }); const same = await route(prisma, s.guild.id, s.bea.id);
    const write = async (userId: string, id: string, text: string) => {
      const now = await routeOf(id); const h = now.hops[0];
      const zone = async (z: number) => (await prisma.zone.findUniqueOrThrow({ where: { id: z } })).name;
      const res = await applyChanges(s.guild.id, userId, {
        routes: [{ id, notes: text, baseUpdatedAt: now.updatedAt.toISOString() }],
        hops: [{ routeId: id, fromZone: await zone(h.fromZoneId), toZone: await zone(h.toZoneId), order: h.order, portalSize: 7, expiresAt: h.expiresAt.toISOString(), status: "ACTIVE", statusNote: text, baseUpdatedAt: h.updatedAt.toISOString() }],
      } as never, "EDITOR");
      expect(res.rejected).toHaveLength(0);
    };
    await write(s.ana.id, r.id, "Peligro"); await write(s.bea.id, r.id, "Libre"); await write(s.bea.id, r.id, "Peligro");
    await write(s.ana.id, same.id, "Peligro");
    await prisma.clan.update({ where: { id: s.guild.id }, data: { createdById: s.bea.id } }); session.current = { user: { id: s.bea.id } }; // ADMIN sin preguntar al bot
    const res = await PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify({ notes: "Peligro", status: "ACTIVE" }) }), { params: Promise.resolve({ clanId: s.guild.id, routeId: same.id }) });
    expect(res.status).toBe(200);
    await erase(s.ana.id);
    const kept = await routeOf(r.id); expect([kept.notes, kept.hops[0].statusNote]).toEqual(["Peligro", "Peligro"]);
    const gone = await routeOf(same.id); expect([gone.notes, gone.hops[0].statusNote]).toEqual([null, null]);
  });
});

describe("deleteAccount", () => {
  it("borra la cuenta, sus dispositivos, sus membresías y sus mapas personales enteros (también lo que otros añadieron)", async () => {
    const s = await scenario(prisma);
    await erase(s.ana.id);
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).toBeNull();
    expect(await prisma.deviceToken.count({ where: { userId: s.ana.id } })).toBe(0);
    expect(await prisma.clanMember.count({ where: { userId: s.ana.id } })).toBe(0);
    expect(await prisma.clan.findUnique({ where: { id: s.personal.id } })).toBeNull();
    expect(await prisma.route.findUnique({ where: { id: s.bInPersonal.id } })).toBeNull();
    expect(await prisma.mapShare.count({ where: { clanId: s.personal.id } })).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: s.bea.id } })).not.toBeNull();
    expect(await prisma.deviceToken.count({ where: { userId: s.bea.id } })).toBe(1);
  });

  it("sus rutas en mapas de otros van a la papelera, sin nota y a nombre de «usuario eliminado», con sus saltos", async () => {
    const s = await scenario(prisma);
    // Una de ellas ya estaba en la papelera desde hace 3 días: conserva su fecha (se barre antes).
    const old = new Date(Date.now() - 3 * 864e5);
    await prisma.route.update({ where: { id: s.aInBeaMap.id }, data: { deletedAt: old, hops: { updateMany: { where: {}, data: { deletedAt: old } } } } });
    const before = Date.now();
    await erase(s.ana.id);
    const g = await ghost();
    const inGuild = await routeOf(s.aInGuild.id);
    expect(inGuild).toMatchObject({ notes: null, createdById: g.id, disabledById: null, clanId: s.guild.id });
    expect(inGuild.deletedAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(inGuild.hops.map((h) => [h.deletedAt?.getTime(), h.statusNote, h.statusSetById])).toEqual(inGuild.hops.map(() => [inGuild.deletedAt!.getTime(), null, null]));
    const inBeaMap = await routeOf(s.aInBeaMap.id);
    expect(inBeaMap).toMatchObject({ notes: null, createdById: g.id, deletedAt: old });
    expect(inBeaMap.hops.every((h) => h.deletedAt?.getTime() === old.getTime())).toBe(true);
    expect(ghostMod.isErasedRoute({ deletedAt: inGuild.deletedAt, createdBy: { discordId: g.discordId } })).toBe(true);
    expect(ghostMod.isErasedRoute({ deletedAt: null, createdBy: { discordId: g.discordId } })).toBe(false);
  });

  it("vacía los textos que escribió en lo de otros, quita su «quién» y no toca lo de Bea", async () => {
    const s = await scenario(prisma);
    await erase(s.ana.id);
    const noted = await routeOf(s.bNoted.id);
    expect(noted).toMatchObject({ notes: null, createdById: s.bea.id, deletedAt: null });
    expect(noted.hops[0]).toMatchObject({ statusNote: null, statusSetById: null, status: "COLLAPSED", deletedAt: null });
    expect(await routeOf(s.bDisabled.id)).toMatchObject({ disabledById: null, status: "DISABLED", createdById: s.bea.id, deletedAt: null });
    const own = await routeOf(s.bOwn.id);
    expect(own.notes).toBe("nota de Bea");
    expect(own.hops[0]).toMatchObject({ statusNote: "nota de Bea en el salto", statusSetById: s.bea.id });
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).anchorNotes).toBeNull();
  });

  it("un texto que otro cambió después no se toca", async () => {
    const s = await scenario(prisma);
    await prisma.route.update({ where: { id: s.bNoted.id }, data: { notes: "la cambió Bea" } });
    await prisma.clan.update({ where: { id: s.guild.id }, data: { anchorNotes: "parte de Bea" } });
    await prisma.auditLog.create({ data: { clanId: s.guild.id, userId: s.bea.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "SAFE", notesLength: 12 }, createdAt: new Date(Date.now() + 1000) } });
    await erase(s.ana.id);
    expect((await routeOf(s.bNoted.id)).notes).toBe("la cambió Bea");
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).anchorNotes).toBe("parte de Bea");
  });

  // El editor de la web manda el texto también cuando solo se cambia el nivel: la línea de quien cambia el color lleva
  // la misma longitud que el parte que ya había. El parte sigue siendo de quien lo escribió.
  it("si otra persona solo cambia el nivel del parte, sigue siendo de quien lo escribió y se vacía", async () => {
    const s = await scenario(prisma);
    await prisma.auditLog.create({ data: { clanId: s.guild.id, userId: s.bea.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "SAFE", notesLength: 20 }, createdAt: new Date(Date.now() + 1000) } });
    await erase(s.ana.id);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).anchorNotes).toBeNull();
  });

  it("si quien se borra solo cambió el nivel de un parte ajeno, el parte no se toca", async () => {
    const s = await scenario(prisma);
    await prisma.clan.update({ where: { id: s.guild.id }, data: { anchorNotes: "parte de Bea" } });
    await prisma.auditLog.createMany({ data: [
      { clanId: s.guild.id, userId: s.bea.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "SAFE", notesLength: 12 }, createdAt: new Date(Date.now() + 1000) },
      { clanId: s.guild.id, userId: s.ana.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "DANGER", notesLength: 12 }, createdAt: new Date(Date.now() + 2000) },
    ] });
    await erase(s.ana.id);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).anchorNotes).toBe("parte de Bea");
  });

  it("con las líneas nuevas manda quién cambió el texto (notesChanged), no quién lo volvió a mandar", async () => {
    const s = await scenario(prisma);
    await prisma.clan.update({ where: { id: s.guild.id }, data: { anchorNotes: "parte de Bea" } });
    await prisma.auditLog.createMany({ data: [
      { clanId: s.guild.id, userId: s.bea.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "SAFE", notesLength: 12, notesChanged: true }, createdAt: new Date(Date.now() + 1000) },
      { clanId: s.guild.id, userId: s.ana.id, action: "ANCHOR_STATUS_UPDATE", details: { level: "DANGER", notesLength: 12, notesChanged: false }, createdAt: new Date(Date.now() + 2000) },
    ] });
    await erase(s.ana.id);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).anchorNotes).toBe("parte de Bea");
  });

  it("la auditoría pasa a «usuario eliminado» y sin details; la de Bea queda igual", async () => {
    const s = await scenario(prisma);
    await erase(s.ana.id);
    const g = await ghost();
    expect(await prisma.auditLog.count({ where: { userId: s.ana.id } })).toBe(0);
    const mine = await prisma.auditLog.findMany({ where: { clanId: s.guild.id, userId: g.id } });
    expect(mine).toHaveLength(5);
    expect(mine.every((a) => a.details === null)).toBe(true);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { clanId: s.guild.id, userId: s.bea.id } })).details).toEqual({ notes: "nota de Bea" });
  });

  it("borra los enlaces que creó y las membresías que nacieron de ellos; el clan de Discord sigue, a nombre de «usuario eliminado»", async () => {
    const s = await scenario(prisma);
    const carl = await discordUser(prisma, "carl");
    const link = await joinByLink(prisma, s.guild.id, s.ana.id, carl.id);
    const r = await erase(s.ana.id);
    expect(r.summary.shareLinks).toBe(1);
    expect(await prisma.mapShare.findUnique({ where: { id: link.id } })).toBeNull();
    expect(await prisma.mapShare.count({ where: { createdById: s.ana.id } })).toBe(0);
    expect(await prisma.clanMember.count({ where: { userId: carl.id, clanId: s.guild.id } })).toBe(0);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: s.guild.id } })).createdById).toBe((await ghost()).id);
    expect(await prisma.clanMember.count({ where: { userId: s.bea.id, clanId: s.guild.id } })).toBe(1);
  });

  it("el resumen cuenta lo hecho y coincide con la simulación, que no toca nada", async () => {
    const s = await scenario(prisma);
    const plan = await del.planDeletion(prisma, s.ana.id);
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
    expect((await routeOf(s.bNoted.id)).notes).toBe("cuidado con el gank");
    expect(plan.discordClanIds).toEqual([s.guild.id]);
    const r = await erase(s.ana.id);
    expect(r.summary).toEqual(plan.summary);
    expect(r.summary).toEqual({
      personalMaps: 1, personalMapRoutes: 1, routesTrashed: 2, hopsTrashed: 4, routeNotesCleared: 1, hopNotesCleared: 1,
      anchorNotesCleared: 1, disabledByCleared: 1, statusSetByCleared: 1, auditLines: 5, shareLinks: 0, discordClans: 1, devices: 1, memberships: 3,
    });
  });

  // El commit puede llegar después del sello (transacción lenta): entonces una bajada entre medias ya tendría su cursor
  // por delante de las rutas tocadas y no las vería nunca. restampAfterCommit vuelve a sellarlas por delante del reloj.
  it("si el sello ya pasó al acabar el commit, restampAfterCommit vuelve a sellar por delante del reloj", async () => {
    const s = await scenario(prisma);
    const r = await prisma.$transaction((tx) => del.deleteAccount(tx, s.ana.id), { maxWait: 10_000, timeout: 120_000 });
    const before = await routeOf(s.bNoted.id);
    const stamp = await del.restampAfterCommit(prisma, { ...r, stamp: new Date(Date.now() - 1000) });
    expect(stamp.getTime()).toBeGreaterThan(Date.now());
    const after = await routeOf(s.bNoted.id);
    expect(after.updatedAt.getTime()).toBe(stamp.getTime());
    expect(after.version).toBe(before.version + 1);
    for (const h of after.hops) if (r.touched.hopIds.includes(h.id)) expect(h.updatedAt.getTime()).toBe(stamp.getTime());
    // Con el sello aún por delante no hace nada.
    expect(await del.restampAfterCommit(prisma, { ...r, stamp })).toBe(stamp);
    expect((await routeOf(s.bNoted.id)).version).toBe(after.version);
  });

  it("el sello de sincronización queda por delante del commit", async () => {
    const s = await scenario(prisma);
    const r = await erase(s.ana.id);
    const after = Date.now();
    expect(r.stamp.getTime()).toBeGreaterThan(after);
    const touched = [await routeOf(s.aInGuild.id), await routeOf(s.aInBeaMap.id), await routeOf(s.bNoted.id)];
    for (const t of touched) expect(t.updatedAt.getTime()).toBeGreaterThanOrEqual(after);
    for (const h of [...touched[0].hops, ...touched[1].hops, touched[2].hops[0]]) expect(h.updatedAt.getTime()).toBeGreaterThanOrEqual(after);
    expect((await routeOf(s.bOwn.id)).updatedAt.getTime()).toBeLessThan(after);
    expect([...r.touched.routeIds].sort()).toEqual([s.aInGuild.id, s.aInBeaMap.id, s.bNoted.id].sort());
  });

  it("reutiliza el mismo «usuario eliminado», nunca lo borra a él y avisa si la cuenta no existe", async () => {
    await erase((await scenario(prisma)).ana.id);
    await erase((await scenario(prisma)).ana.id);
    expect(await prisma.user.count({ where: { discordId: ghostMod.DELETED_USER_DISCORD_ID } })).toBe(1);
    await expect(erase((await ghost()).id)).rejects.toThrow();
    await expect(erase("cnoexiste000000000000000000")).rejects.toBeInstanceOf(del.AccountNotFoundError);
    expect(await prisma.user.count({ where: { discordId: ghostMod.DELETED_USER_DISCORD_ID } })).toBe(1);
  });
});
