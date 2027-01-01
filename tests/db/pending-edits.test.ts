// Lo que se escribió en el móvil sin conexión no se pierde porque entretanto haya cambiado OTRA cosa de la ruta.
import { it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";

vi.mock("@/lib/vigil-bot-client", () => ({
  fetchUserRoleFromBot: vi.fn(), fetchGuildHealth: vi.fn(), fetchUserGuildPermissions: vi.fn(),
  GuildOrMemberNotFoundError: class extends Error {}, BotUnavailableError: class extends Error {},
}));
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-pending-0123456789abcdef";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let sync: typeof import("@/lib/sync");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  sync = await import("@/lib/sync");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const NAMES = ["Casitos-Atinaum", "Hiles-Izizaum", "Coros-Atinaum", "Siros-Ofurlos"];
const inH = (h: number) => new Date(Date.now() + h * 3600e3);
let seq = 0;
async function setup(path: number[] = [0, 1, 2], isGuest = false) {
  seq++;
  const u = await prisma.user.create({ data: { discordId: `7000000000000000${seq}`, discordUsername: `p${seq}`, email: `p${seq}@x.test`, isGuest } });
  const clan = await prisma.clan.create({ data: { name: `pending-${seq}`, kind: "PERSONAL", createdById: u.id } });
  await prisma.clanMember.create({ data: { userId: u.id, clanId: clan.id, appRole: "ADMIN", roleSource: "personal:owner" } });
  const z = await Promise.all(NAMES.map((name) => prisma.zone.upsert({ where: { name }, create: { name, type: "AVALON", tier: 6 }, update: {} })));
  session.current = { user: { id: u.id } };
  const make = (p: number[], expires = inH(2)) => prisma.route.create({
    data: { clanId: clan.id, createdById: u.id, notes: "antes", hops: { create: p.slice(1).map((to, i) => ({ order: i, fromZoneId: z[p[i]].id, toZoneId: z[to].id, portalSize: 7, expiresAt: expires })) } },
    include: { hops: { orderBy: { order: "asc" } } },
  });
  const route = await make(path);
  // Lo que el móvil bajó por última vez: con esas versiones subirá lo que cambie sin conexión.
  const seen = await sync.pullChanges(clan.id, null);
  const routeBase = seen.routes.find((r) => r.id === route.id)!.updatedAt;
  const noteFromPhone = (userId = u.id) => sync.applyChanges(clan.id, userId, { routes: [{ id: route.id, notes: "escrita sin conexión", baseUpdatedAt: routeBase }], hops: [] }, "ADMIN");
  return { u, clan, route, make, seen, noteFromPhone };
}
const params = <T extends object>(p: T) => ({ params: Promise.resolve(p) });
const json = (method: string, body?: unknown, url = "http://t/x") => new Request(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const tick = () => new Promise((r) => setTimeout(r, 5));   // que la fecha nueva no coincida con la anterior
type Setup = Awaited<ReturnType<typeof setup>>;

const webChanges: [string, (s: Setup) => Promise<Response>][] = [
  ["ampliar un portal", async ({ clan, route }) => (await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route"))
    .PATCH(json("PATCH", { addMinutes: 30 }), params({ clanId: clan.id, routeId: route.id, hopId: String(route.hops[0].id) }))],
  ["quitar un portal", async ({ clan, route }) => (await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route"))
    .DELETE(json("DELETE"), params({ clanId: clan.id, routeId: route.id, hopId: String(route.hops[1].id) }))],
  ["quitar portales desde la lista", async ({ clan, route }) => (await import("@/app/api/clans/[clanId]/routes/[routeId]/route"))
    .DELETE(json("DELETE", undefined, `http://t/x?hops=${route.hops[1].id}`), params({ clanId: clan.id, routeId: route.id }))],
  ["añadir un portal", async ({ clan, route }) => (await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route"))
    .POST(json("POST", { fromZone: NAMES[2], toZone: NAMES[3], portalSize: 7, expiresAt: inH(3).toISOString() }), params({ clanId: clan.id, routeId: route.id }))],
  ["fusionar otra ruta en ella", async ({ clan, route, make }) => (await import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route"))
    .POST(json("POST", { sourceRouteId: (await make([2, 3])).id, position: "append" }), params({ clanId: clan.id, routeId: route.id }))],
];
it.each(webChanges)("%s desde la web no tira la nota de ruta que el móvil tenía sin subir", async (_name, change) => {
  const s = await setup();
  await tick();
  expect((await change(s)).ok).toBe(true);
  const r = await s.noteFromPhone();
  expect(r.rejected).toEqual([]);
  const after = await prisma.route.findUniqueOrThrow({ where: { id: s.route.id } });
  expect(after.notes).toBe("escrita sin conexión");
  expect(after.version).toBeGreaterThan(s.route.version + 1);   // la web sigue viendo que la ruta ha cambiado
});

it("si lo que cambió en la web es la nota, sigue mandando el servidor", async () => {
  const s = await setup();
  await tick();
  const { PATCH } = await import("@/app/api/clans/[clanId]/routes/[routeId]/route");
  expect((await PATCH(json("PATCH", { notes: "de la web" }), params({ clanId: s.clan.id, routeId: s.route.id }))).ok).toBe(true);
  expect((await s.noteFromPhone()).rejected).toMatchObject([{ reason: "stale", server: { notes: "de la web" } }]);
});

it("el portal ampliado sí llega al móvil", async () => {
  const s = await setup();
  await tick();
  await webChanges[0][1](s);
  const pulled = await sync.pullChanges(s.clan.id, new Date(s.seen.serverTime));
  expect(pulled.hops.map((h) => h.id)).toEqual([s.route.hops[0].id]);
});

// La app 2.0.0 marca la ruta «Caducada» con la hora antigua y solo lo corrige al volver a bajar la ruta.
it.each(webChanges)("tras %s, la ruta también vuelve a bajar", async (_name, change) => {
  const s = await setup();
  await tick();
  await change(s);
  const pulled = await sync.pullChanges(s.clan.id, new Date(s.seen.serverTime));
  expect(pulled.routes.find((r) => r.id === s.route.id)).toMatchObject({ status: "ACTIVE", deletedAt: null, notes: "antes" });
});

it.each(webChanges)("tras %s, un borrado hecho sin conexión no se lleva portales que ese móvil no ha visto", async (_name, change) => {
  const s = await setup();
  await tick();
  await change(s);
  const r = await sync.applyChanges(s.clan.id, s.u.id, { routes: [{ id: s.route.id, notes: "antes", deletedAt: new Date().toISOString(), baseUpdatedAt: s.seen.routes[0].updatedAt }], hops: [] }, "ADMIN");
  expect(r.rejected).toMatchObject([{ reason: "stale" }]);
  expect((await prisma.route.findUniqueOrThrow({ where: { id: s.route.id } })).deletedAt).toBeNull();
});

it("varios cambios de portales seguidos, y cualquier versión intermedia, tampoco tiran la nota", async () => {
  const s = await setup();
  await tick(); await webChanges[0][1](s);
  const middle = (await prisma.route.findUniqueOrThrow({ where: { id: s.route.id } })).updatedAt.toISOString();
  await tick(); await webChanges[3][1](s);
  const push = (notes: string, baseUpdatedAt: string) => sync.applyChanges(s.clan.id, s.u.id, { routes: [{ id: s.route.id, notes, status: "ACTIVE", deletedAt: null, baseUpdatedAt }], hops: [] }, "ADMIN");
  expect((await push("del primero", middle)).rejected).toEqual([]);
  expect((await push("del segundo", s.seen.routes[0].updatedAt)).rejected).toMatchObject([{ reason: "stale", server: { notes: "del primero" } }]);
});

it("una nota cambiada en la web manda aunque después se amplíe un portal", async () => {
  const s = await setup();
  await tick();
  const { PATCH } = await import("@/app/api/clans/[clanId]/routes/[routeId]/route");
  await PATCH(json("PATCH", { notes: "de la web" }), params({ clanId: s.clan.id, routeId: s.route.id }));
  await tick(); await webChanges[0][1](s);
  expect((await s.noteFromPhone()).rejected).toMatchObject([{ reason: "stale", server: { notes: "de la web" } }]);
});

it("ampliar un portal tras el borrado de una cuenta no tapa su sello ni deja volver la nota vaciada", async () => {
  const s = await setup();
  await tick(); await webChanges[0][1](s);
  const stamp = new Date(Date.now() + 30_000);   // como stampTouched: por delante del reloj
  await prisma.route.updateMany({ where: { id: s.route.id }, data: { notes: null, updatedAt: stamp } });
  await webChanges[0][1](s);
  const after = await prisma.route.findUniqueOrThrow({ where: { id: s.route.id } });
  expect(after.updatedAt.getTime()).toBeGreaterThan(stamp.getTime());
  expect((await s.noteFromPhone()).rejected).toMatchObject([{ reason: "stale", server: { notes: null } }]);
});

it("quitar el último portal sigue mandando la ruta a la papelera en los demás móviles", async () => {
  const s = await setup([0, 1]);
  await tick();
  const { DELETE } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
  await DELETE(json("DELETE"), params({ clanId: s.clan.id, routeId: s.route.id, hopId: String(s.route.hops[0].id) }));
  const pulled = await sync.pullChanges(s.clan.id, new Date(s.seen.serverTime));
  expect(pulled.routes).toMatchObject([{ id: s.route.id }]);
  expect(pulled.routes[0].deletedAt).not.toBeNull();
});

// Borrar y sincronizar; después, sin conexión: restaurar, cambiar un portal y volver a conectarse.
it("restaurar una ruta y cambiar un portal sin conexión: llegan las dos cosas", async () => {
  const s = await setup();
  const at = new Date().toISOString();
  await sync.applyChanges(s.clan.id, s.u.id, { routes: [{ id: s.route.id, deletedAt: at, baseUpdatedAt: s.seen.routes[0].updatedAt }], hops: [] }, "ADMIN");
  const trashed = await sync.pullChanges(s.clan.id, null);
  const [h0, h1] = trashed.hops;
  await tick();
  const edit = (h: typeof h0, base: string) => ({ routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone, order: h.order, portalSize: 7 as const, expiresAt: h.expiresAt, status: "WATCHED" as const, statusNote: "gankers", deletedAt: null, baseUpdatedAt: base });
  const r = await sync.applyChanges(s.clan.id, s.u.id, {
    routes: [{ id: s.route.id, notes: "de vuelta", deletedAt: null, baseUpdatedAt: trashed.routes[0].updatedAt }], hops: [edit(h0, h0.updatedAt)],
  }, "ADMIN");
  expect(r.rejected).toEqual([]);
  const after = await prisma.route.findUniqueOrThrow({ where: { id: s.route.id }, include: { hops: { orderBy: { order: "asc" } } } });
  expect(after).toMatchObject({ notes: "de vuelta", deletedAt: null, hops: [{ status: "WATCHED", statusNote: "gankers", deletedAt: null }, { status: "ACTIVE", deletedAt: null }] });
  // Una versión que no es la que se restauró sigue sin valer.
  expect((await sync.applyChanges(s.clan.id, s.u.id, { routes: [], hops: [edit(h1, h1.updatedAt)] }, "ADMIN")).rejected).toMatchObject([{ reason: "stale" }]);
});

it("cambiar un portal y borrar la ruta sin conexión: el portal va a la papelera con su nota", async () => {
  const s = await setup();
  await tick();
  const h = s.seen.hops[0]; const at = new Date().toISOString();
  const r = await sync.applyChanges(s.clan.id, s.u.id, {
    routes: [{ id: s.route.id, deletedAt: at, baseUpdatedAt: s.seen.routes[0].updatedAt }],
    hops: [{ routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone, order: h.order, portalSize: 7, expiresAt: h.expiresAt, status: "ACTIVE", statusNote: "ojo", deletedAt: at, baseUpdatedAt: h.updatedAt }],
  }, "ADMIN");
  expect(r.rejected).toEqual([]);
  expect(await prisma.routeHop.findUniqueOrThrow({ where: { id: h.id } })).toMatchObject({ statusNote: "ojo", deletedAt: new Date(at) });
});

it("pasar de invitado a Discord no tira lo que el invitado tenía sin subir", async () => {
  const s = await setup([0, 1], true);
  await prisma.routeHop.update({ where: { id: s.route.hops[0].id }, data: { statusSetById: s.u.id } });
  const hopBase = (await prisma.routeHop.findUniqueOrThrow({ where: { id: s.route.hops[0].id } })).updatedAt.toISOString();
  const real = await prisma.user.create({ data: { discordId: `7100000000000000${seq}`, discordUsername: "real", email: `real${seq}@x.test` } });
  await tick();
  const { mergeGuestInto } = await import("@/lib/guest");
  expect(await mergeGuestInto(s.u.id, real.id)).toBe(1);
  expect((await s.noteFromPhone(real.id)).rejected).toEqual([]);
  const h = s.seen.hops[0];
  const r = await sync.applyChanges(s.clan.id, real.id, { routes: [], hops: [{ routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone, order: h.order, portalSize: 7, expiresAt: h.expiresAt, status: "ACTIVE", statusNote: "ojo", baseUpdatedAt: hopBase }] }, "ADMIN");
  expect(r.rejected).toEqual([]);
  expect(await prisma.route.findUniqueOrThrow({ where: { id: s.route.id }, include: { hops: true } })).toMatchObject({ createdById: real.id, notes: "escrita sin conexión", hops: [{ statusNote: "ojo" }] });
});

it("cambiar la nota justo después del borrado de una cuenta no retrocede la fecha: la nota vieja de un móvil no la pisa", async () => {
  for (const from of ["web", "móvil"]) {
    const s = await setup();
    const stamp = new Date(Date.now() + 1_500);
    await prisma.route.updateMany({ where: { id: s.route.id }, data: { updatedAt: stamp } });
    const note = { routes: [{ id: s.route.id, notes: "nueva", baseUpdatedAt: stamp.toISOString() }], hops: [] };
    if (from === "móvil") expect((await sync.applyChanges(s.clan.id, s.u.id, note, "ADMIN")).rejected).toEqual([]);
    else expect((await (await import("@/app/api/clans/[clanId]/routes/[routeId]/route")).PATCH(json("PATCH", { notes: "nueva" }), params({ clanId: s.clan.id, routeId: s.route.id }))).ok).toBe(true);
    await new Promise((r) => setTimeout(r, Math.max(0, stamp.getTime() - Date.now()) + 20));
    await webChanges[0][1](s);
    const late = await sync.applyChanges(s.clan.id, s.u.id, { routes: [{ id: s.route.id, notes: "vieja", baseUpdatedAt: stamp.toISOString() }], hops: [] }, "ADMIN");
    expect(late.rejected, from).toMatchObject([{ reason: "stale", server: { notes: "nueva" } }]);
  }
});
