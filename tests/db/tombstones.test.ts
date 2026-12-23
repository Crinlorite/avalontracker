// Lo que se borra en la web deja lápida: la app se entera al bajar y no puede devolverlo al subir.
// Y quien solo puede ver recibe la fila del servidor en vez de un 403 que le corta la sincronización.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, personalMap, route, zones } from "./deletion-fixtures";

const session = { current: null as null | { user: { id: string } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-tombstones-0123456789abcd";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  await zones(prisma);
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const A = "Casitos-Atinaum", B = "Hiles-Izizaum", C = "Coros-Atinaum";
const ctx = <T,>(params: T) => ({ params: Promise.resolve(params) });
const web = (method: string, body?: unknown) => new Request("http://t/x", { method, body: body === undefined ? undefined : JSON.stringify(body) });
const inH = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
const tick = () => new Promise((r) => setTimeout(r, 15));
type Hop = { id: number; routeId: string; fromZone: string; toZone: string; order: number; portalSize: number; expiresAt: string; deletedAt: string | null; updatedAt: string };
type Pull = { routes: { id: string; notes: string | null; deletedAt: string | null; updatedAt: string }[]; hops: Hop[]; serverTime: string };

async function device(clanId: string, userId: string) {
  const { token } = await dt.createDeviceToken(userId, "t");
  const changes = await import("@/app/api/v1/maps/[id]/changes/route");
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  return {
    pull: async (since?: string): Promise<Pull> => (await changes.GET(new Request(`http://t/x${since ? `?since=${encodeURIComponent(since)}` : ""}`, { headers }), ctx({ id: clanId }))).json(),
    pushRaw: (b: unknown) => changes.POST(new Request("http://t/x", { method: "POST", headers, body: JSON.stringify(b) }), ctx({ id: clanId })),
    push: async function (b: unknown) { const r = await this.pushRaw(b); expect(r.status).toBe(200); return r.json(); },
  };
}
async function setup() {
  const ana = await discordUser(prisma, "ana"); const map = await personalMap(prisma, ana.id);
  session.current = { user: { id: ana.id } };
  return { ana, map, phone: await device(map.id, ana.id) };
}
async function member(clanId: string, appRole: "VIEWER" | "CONTRIBUTOR") {
  const u = await discordUser(prisma, appRole.toLowerCase());
  await prisma.clanMember.create({ data: { userId: u.id, clanId, appRole, roleSource: "test" } });
  return { u, phone: await device(clanId, u.id) };
}
const edit = (h: Hop) => ({ routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone, order: h.order, portalSize: h.portalSize, expiresAt: inH(5), status: "ACTIVE", deletedAt: null, baseUpdatedAt: h.updatedAt });
const liveEdges = async (clanId: string) => (await prisma.routeHop.findMany({ where: { deletedAt: null, route: { clanId, deletedAt: null } }, include: { fromZone: true, toZone: true }, orderBy: { order: "asc" } })).map((h) => `${h.fromZone.name}>${h.toZone.name}`);

describe("borrar un salto desde el panel", () => {
  it("baja como borrado, una edición vieja no lo devuelve y sale en la papelera", async () => {
    const { map, phone } = await setup(); const r = await route(prisma, map.id, session.current!.user.id);
    const first = await phone.pull(); const old = first.hops.find((h) => h.fromZone === A)!; await tick();
    const { DELETE, PATCH } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
    const at = ctx({ clanId: map.id, routeId: r.id, hopId: String(old.id) });
    expect((await DELETE(web("DELETE"), at)).status).toBe(204);
    const next = await phone.pull(first.serverTime);
    expect(next.hops.map((h) => [h.fromZone, h.deletedAt !== null])).toEqual([[A, true]]);
    expect(next.routes[0].deletedAt).toBeNull();
    const res = await phone.push({ hops: [edit(old)] });
    expect(res.applied).toHaveLength(0); expect(res.rejected[0]).toMatchObject({ reason: "stale" });
    expect(await liveEdges(map.id)).toEqual([`${B}>${C}`]);
    expect((await DELETE(web("DELETE"), at)).status).toBe(404); expect((await PATCH(web("PATCH", { status: "WATCHED" }), at)).status).toBe(404);
    const trash = await (await (await import("@/app/api/clans/[clanId]/trash/route")).GET(web("GET"), ctx({ clanId: map.id }))).json();
    expect(trash.events).toHaveLength(1);
  });

  it("se puede volver a añadir en el momento, y al borrar el último la ruta va entera a la papelera", async () => {
    const { map } = await setup(); const r = await route(prisma, map.id, session.current!.user.id, { hopNote: "nota vieja" });
    const hop = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
    const del = (id: number) => hop.DELETE(web("DELETE"), ctx({ clanId: map.id, routeId: r.id, hopId: String(id) }));
    expect((await del(r.hops[0].id)).status).toBe(204);
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route");
    const add = () => POST(web("POST", { fromZone: A, toZone: B, portalSize: 20, expiresAt: inH(4) }), ctx({ clanId: map.id, routeId: r.id }));
    const back = await add(); expect(back.status).toBe(201);
    expect(await back.json()).toMatchObject({ portalSize: 20, deletedAt: null, statusNote: null, status: "ACTIVE" });
    expect((await add()).status).toBe(409); // ya está vivo
    for (const h of await prisma.routeHop.findMany({ where: { routeId: r.id } })) expect((await del(h.id)).status).toBe(204);
    expect((await prisma.route.findUniqueOrThrow({ where: { id: r.id } })).deletedAt).not.toBeNull();
  });
});

describe("fusionar rutas", () => {
  it("la origen baja como borrada, sus saltos conservan el id y una edición vieja no la devuelve", async () => {
    const { ana, map, phone } = await setup(); const [a, b, c] = await zones(prisma);
    const mk = (from: number, to: number) => prisma.route.create({ data: { clanId: map.id, createdById: ana.id, hops: { create: [{ order: 0, fromZoneId: from, toZoneId: to, portalSize: 7, expiresAt: new Date(inH(3)) }] } }, include: { hops: true } });
    const target = await mk(a.id, b.id); const source = await mk(b.id, c.id);
    // El destino ya tuvo ese tramo y se borró: su lápida no puede impedir la fusión.
    await prisma.routeHop.create({ data: { routeId: target.id, order: 1, fromZoneId: b.id, toZoneId: c.id, portalSize: 7, expiresAt: new Date(inH(1)), deletedAt: new Date() } });
    const first = await phone.pull(); const oldRoute = first.routes.find((r) => r.id === source.id)!; const oldHop = first.hops.find((h) => h.routeId === source.id)!; await tick();
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route");
    const res = await POST(web("POST", { sourceRouteId: source.id }), ctx({ clanId: map.id, routeId: target.id }));
    expect(res.status).toBe(200); expect((await res.json()).hops.map((h: { id: number }) => h.id)).toEqual([target.hops[0].id, source.hops[0].id]);
    const next = await phone.pull(first.serverTime);
    expect(next.routes.find((r) => r.id === source.id)!.deletedAt).not.toBeNull();
    expect(next.hops.filter((h) => h.routeId === source.id).map((h) => h.deletedAt !== null)).toEqual([true]);
    expect(next.hops.find((h) => h.routeId === target.id && h.fromZone === B)!.deletedAt).toBeNull();
    const push = await phone.push({ routes: [{ id: source.id, notes: "vieja", baseUpdatedAt: oldRoute.updatedAt }], hops: [edit(oldHop)] });
    expect(push.applied).toHaveLength(0);
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`, `${B}>${C}`]);
  });
});

describe("filas que el servidor ya no tiene", () => {
  it("con base conocida no se crean: la ruta sale del móvil y el salto vuelve como borrado", async () => {
    const { ana, map, phone } = await setup(); const r = await route(prisma, map.id, ana.id); const gone = await route(prisma, map.id, ana.id);
    const p = await phone.pull(); const hop = p.hops.find((h) => h.routeId === r.id && h.fromZone === A)!; const g = p.routes.find((x) => x.id === gone.id)!;
    await prisma.routeHop.delete({ where: { id: hop.id } }); await prisma.route.delete({ where: { id: gone.id } });
    const res = await phone.push({ routes: [{ id: gone.id, notes: "x", baseUpdatedAt: g.updatedAt }], hops: [edit(hop), edit(p.hops.find((h) => h.routeId === gone.id)!)] });
    expect(res.applied).toHaveLength(0);
    expect(res.rejected.map((x: { key: { kind: string }; reason: string }) => [x.key.kind, x.reason])).toEqual([["route", "not_in_map"], ["hop", "stale"], ["hop", "not_in_map"]]);
    expect(res.rejected[1].server).toMatchObject({ routeId: r.id, fromZone: A, toZone: B }); expect(res.rejected[1].server.deletedAt).toEqual(expect.any(String));
    expect(await prisma.route.count({ where: { id: gone.id } })).toBe(0); expect(await prisma.routeHop.count({ where: { routeId: r.id } })).toBe(1);
  });
});

describe("subir sin permiso de edición", () => {
  it("VIEWER: 200, nada cambia y recibe las filas del servidor; un salto nuevo no se lleva la ruta por delante", async () => {
    const { ana, map } = await setup(); const r = await route(prisma, map.id, ana.id, { notes: "original" });
    const { phone } = await member(map.id, "VIEWER"); const p = await phone.pull(); const id = crypto.randomUUID();
    const res = await phone.push({
      routes: [{ id: r.id, notes: "cambiada", deletedAt: inH(0), baseUpdatedAt: p.routes[0].updatedAt }, { id, notes: "mía" }],
      hops: [edit(p.hops[0]), { routeId: r.id, fromZone: C, toZone: A, order: 2, portalSize: 7, expiresAt: inH(2) }],
    });
    expect(res.applied).toHaveLength(0);
    expect(res.rejected.map((x: { reason: string }) => x.reason)).toEqual(["stale", "not_in_map", "stale", "stale"]);
    expect(res.rejected[0].server).toMatchObject({ notes: "original", deletedAt: null });
    expect(res.rejected[2].server).toMatchObject({ expiresAt: p.hops[0].expiresAt, deletedAt: null });
    expect(res.rejected[3].server.deletedAt).toEqual(expect.any(String));
    expect(await prisma.route.count({ where: { clanId: map.id } })).toBe(1); expect(await prisma.routeHop.count({ where: { routeId: r.id } })).toBe(2);
  });

  it("CONTRIBUTOR: lo mismo que en la web, crea y edita pero no borra ni restaura", async () => {
    const { ana, map } = await setup(); const r = await route(prisma, map.id, ana.id);
    const { phone } = await member(map.id, "CONTRIBUTOR"); const p = await phone.pull(); const id = crypto.randomUUID();
    const res = await phone.push({ routes: [{ id, notes: "mía", deletedAt: null }], hops: [{ routeId: id, fromZone: A, toZone: C, order: 0, portalSize: 7, expiresAt: inH(2), deletedAt: null }, edit(p.hops[0])] });
    expect(res.applied).toHaveLength(3);
    const q = await phone.pull(); const mine = q.routes.find((x) => x.id === r.id)!; const h = q.hops.find((x) => x.routeId === r.id && x.fromZone === B)!;
    const del = await phone.push({ routes: [{ id: r.id, deletedAt: inH(0), baseUpdatedAt: mine.updatedAt }], hops: [{ ...edit(h), deletedAt: inH(0) }] });
    expect(del.applied).toHaveLength(0); expect(del.rejected.map((x: { reason: string }) => x.reason)).toEqual(["stale", "stale"]);
    expect((await prisma.route.findUniqueOrThrow({ where: { id: r.id } })).deletedAt).toBeNull();
    // Lo que está en la papelera no lo saca de ahí.
    const at = new Date(); await prisma.routeHop.update({ where: { id: h.id }, data: { deletedAt: at } });
    const t = (await phone.pull()).hops.find((x) => x.id === h.id)!;
    expect((await phone.push({ hops: [edit(t)] })).applied).toHaveLength(0);
    expect((await prisma.routeHop.findUniqueOrThrow({ where: { id: h.id } })).deletedAt).toEqual(at);
  });
});
