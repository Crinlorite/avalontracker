// Sincronización de los borrados de la web (salto a salto y al fusionar rutas) y reparto de permisos al subir:
// lo que el rol no permite se responde con la fila del servidor.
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
  it("baja como borrado, una edición anterior se rechaza y sale en la papelera", async () => {
    const { map, phone } = await setup(); const r = await route(prisma, map.id, session.current!.user.id);
    const first = await phone.pull(); const old = first.hops.find((h) => h.fromZone === A)!; await tick();
    const { DELETE, PATCH } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
    const at = ctx({ clanId: map.id, routeId: r.id, hopId: String(old.id) });
    expect((await DELETE(web("DELETE"), at)).status).toBe(204);
    const next = await phone.pull(first.serverTime);
    expect(next.hops.map((h) => [h.fromZone, h.deletedAt !== null])).toEqual([[A, true]]);
    expect(next.routes).toEqual([]);   // la ruta sigue como estaba: solo baja el portal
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

describe("añadir un salto", () => {
  it("una zona que solo queda en la papelera no cuenta como parte de la ruta", async () => {
    const { map } = await setup(); const r = await route(prisma, map.id, session.current!.user.id);
    await prisma.routeHop.updateMany({ where: { routeId: r.id, fromZone: { name: B } }, data: { deletedAt: new Date() } });
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route");
    const add = (extra = {}) => POST(web("POST", { fromZone: C, toZone: A, portalSize: 7, expiresAt: inH(4), ...extra }), ctx({ clanId: map.id, routeId: r.id }));
    expect((await add()).status).toBe(400);
    expect((await add({ allowBrokenChain: true })).status).toBe(201);
  });
});

describe("fusionar rutas", () => {
  it("la origen baja como borrada, sus saltos conservan el id y una edición anterior se rechaza", async () => {
    const { ana, map, phone } = await setup(); const [a, b, c] = await zones(prisma);
    const mk = (from: number, to: number) => prisma.route.create({ data: { clanId: map.id, createdById: ana.id, hops: { create: [{ order: 0, fromZoneId: from, toZoneId: to, portalSize: 7, expiresAt: new Date(inH(3)) }] } }, include: { hops: true } });
    const target = await mk(a.id, b.id); const source = await mk(b.id, c.id);
    // El destino ya tuvo ese tramo y se borró: la fusión lo recupera.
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

describe("fusionar rutas creadas en la app", () => {
  it("se fusionan igual que las creadas en la web, aunque su id lo ponga el móvil", async () => {
    const { map, phone } = await setup();
    const target = crypto.randomUUID(), source = crypto.randomUUID();
    const hop = (routeId: string, fromZone: string, toZone: string) => ({ routeId, fromZone, toZone, order: 0, portalSize: 7, expiresAt: inH(3) });
    await phone.push({ routes: [{ id: target }, { id: source }], hops: [hop(target, A, B), hop(source, B, C)] });
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route");
    const merge = (sourceRouteId: string) => POST(web("POST", { sourceRouteId }), ctx({ clanId: map.id, routeId: target }));
    expect((await merge("no-es-un-id")).status).toBe(400);
    expect((await merge(source)).status).toBe(200);
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`, `${B}>${C}`]);
  });
});

describe("después de fusionar", () => {
  async function merged() {
    const { ana, map, phone } = await setup(); const [a, b, c] = await zones(prisma);
    const mk = (...legs: [number, number][]) => prisma.route.create({ data: { clanId: map.id, createdById: ana.id, hops: { create: legs.map(([f, t], order) => ({ order, fromZoneId: f, toZoneId: t, portalSize: 7, expiresAt: new Date(inH(3)) })) } }, include: { hops: true } });
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route");
    const merge = (into: string, from: string) => POST(web("POST", { sourceRouteId: from }), ctx({ clanId: map.id, routeId: into }));
    return { map, phone, mk, merge, a, b, c };
  }

  it("la origen no se restaura, ni desde la app ni desde el panel: sus saltos siguen en el destino", async () => {
    const { map, phone, mk, merge, a, b, c } = await merged();
    const target = await mk([a.id, b.id]); const source = await mk([b.id, c.id]);
    expect((await merge(target.id, source.id)).status).toBe(200);
    const row = (await phone.pull()).routes.find((r) => r.id === source.id)!;
    const res = await phone.push({ routes: [{ id: source.id, notes: null, deletedAt: null, baseUpdatedAt: row.updatedAt }] });
    expect(res.applied).toHaveLength(0); expect(res.rejected[0]).toMatchObject({ reason: "stale", server: { deletedAt: row.deletedAt } });
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/restore/route");
    expect((await POST(web("POST"), ctx({ clanId: map.id, routeId: source.id }))).status).toBe(400);
    const trash = await (await (await import("@/app/api/clans/[clanId]/trash/route")).GET(web("GET"), ctx({ clanId: map.id }))).json();
    expect(trash.events).toEqual([]);
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`, `${B}>${C}`]);
  });

  it("lo que la origen ya tenía en la papelera se puede recuperar", async () => {
    const { map, mk, merge, a, b, c } = await merged();
    const target = await mk([a.id, b.id]); const source = await mk([b.id, c.id], [c.id, a.id]);
    await prisma.routeHop.update({ where: { id: source.hops[1].id }, data: { deletedAt: new Date(Date.now() - 60_000) } });
    expect((await merge(target.id, source.id)).status).toBe(200);
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/restore/route");
    expect(await (await POST(web("POST"), ctx({ clanId: map.id, routeId: source.id }))).json()).toMatchObject({ restored: 1 });
    expect((await liveEdges(map.id)).sort()).toEqual([`${A}>${B}`, `${B}>${C}`, `${C}>${A}`].sort());
    // Y con la ruta otra vez viva, lo fusionado sigue sin aparecer como recuperable.
    const trash = await (await (await import("@/app/api/clans/[clanId]/trash/route")).GET(web("GET"), ctx({ clanId: map.id }))).json();
    expect(trash.events).toEqual([]);
  });

  it("una origen sin saltos vivos se fusiona igual: va a la papelera", async () => {
    const { mk, merge, a, b } = await merged();
    const target = await mk([a.id, b.id]); const source = await mk();
    expect((await merge(target.id, source.id)).status).toBe(200);
    expect((await prisma.route.findUniqueOrThrow({ where: { id: source.id } })).deletedAt).not.toBeNull();
  });
});

describe("una ruta que está en la papelera", () => {
  it("se restaura aunque tenga un salto borrado con el reloj de un móvil adelantado", async () => {
    const { ana, map, phone } = await setup(); const r = await route(prisma, map.id, ana.id); const at = new Date();
    await prisma.routeHop.update({ where: { id: r.hops[1].id }, data: { deletedAt: new Date(at.getTime() + 60_000) } });
    await prisma.route.update({ where: { id: r.id }, data: { deletedAt: at } }); await prisma.routeHop.update({ where: { id: r.hops[0].id }, data: { deletedAt: at } });
    const row = (await phone.pull()).routes[0];
    expect((await phone.push({ routes: [{ id: r.id, notes: null, deletedAt: null, baseUpdatedAt: row.updatedAt }] })).applied).toHaveLength(1);
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`]);
  });

  it("un salto que llega para ella se queda en la papelera y vuelve al restaurarla", async () => {
    const { ana, map, phone } = await setup(); const r = await route(prisma, map.id, ana.id);
    const { phone: other } = await member(map.id, "CONTRIBUTOR");
    const at = new Date(); await prisma.route.update({ where: { id: r.id }, data: { deletedAt: at } }); await prisma.routeHop.updateMany({ where: { routeId: r.id }, data: { deletedAt: at } });
    const res = await other.push({ hops: [{ routeId: r.id, fromZone: C, toZone: A, order: 2, portalSize: 7, expiresAt: inH(2), deletedAt: null }] });
    expect(res.applied[0].server.deletedAt).toBe(at.toISOString());
    // Tampoco se saca de ahí un salto suelto, con el rol que sea.
    const h = (await phone.pull()).hops.find((x) => x.fromZone === A)!;
    await phone.push({ hops: [edit(h)] });
    expect(await prisma.routeHop.count({ where: { routeId: r.id, deletedAt: null } })).toBe(0);
    const row = (await phone.pull()).routes[0];
    await phone.push({ routes: [{ id: r.id, notes: null, deletedAt: null, baseUpdatedAt: row.updatedAt }] });
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`, `${B}>${C}`, `${C}>${A}`]);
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

describe("saltos nuevos que llegan antes que su ruta", () => {
  it("esperan a la ruta: suben los dos en la siguiente", async () => {
    const { phone } = await setup(); const id = crypto.randomUUID();
    const hop = { routeId: id, fromZone: A, toZone: B, order: 0, portalSize: 7, expiresAt: inH(2) };
    const first = await phone.push({ hops: [hop] });
    expect(first.rejected).toEqual([{ key: { kind: "hop", routeId: id, fromZone: A, toZone: B }, reason: "stale" }]);
    expect((await phone.push({ routes: [{ id, notes: "x" }], hops: [hop] })).applied).toHaveLength(2);
  });
});

describe("subir sin permiso de edición", () => {
  it("VIEWER: 200, nada cambia y recibe las filas del servidor; la ruta se queda como estaba", async () => {
    const { ana, map } = await setup(); const r = await route(prisma, map.id, ana.id, { notes: "original" });
    const { phone } = await member(map.id, "VIEWER"); const p = await phone.pull(); const id = crypto.randomUUID();
    const res = await phone.push({
      routes: [{ id: r.id, notes: "cambiada", deletedAt: inH(0), baseUpdatedAt: p.routes[0].updatedAt }, { id, notes: "mía" }],
      hops: [edit(p.hops[0]), { routeId: r.id, fromZone: C, toZone: A, order: 2, portalSize: 7, expiresAt: inH(2) }],
    });
    expect(res.applied).toHaveLength(0);
    expect(res.rejected.map((x: { reason: string }) => x.reason)).toEqual(["stale", "stale", "stale", "stale"]);
    expect(res.rejected[1].server).toBeUndefined(); // su ruta nueva no se da por perdida: sigue pendiente en el móvil
    expect(res.rejected[0].server).toMatchObject({ notes: "original", deletedAt: null });
    expect(res.rejected[2].server).toMatchObject({ expiresAt: p.hops[0].expiresAt, deletedAt: null });
    expect(res.rejected[3].server.deletedAt).toEqual(expect.any(String));
    expect(await prisma.route.count({ where: { clanId: map.id } })).toBe(1); expect(await prisma.routeHop.count({ where: { routeId: r.id } })).toBe(2);
  });

  it("VIEWER: una ruta nueva con sus saltos no recibe not_in_map, que la quitaría del móvil", async () => {
    const { map } = await setup(); const { phone } = await member(map.id, "VIEWER"); const id = crypto.randomUUID();
    const res = await phone.push({ routes: [{ id, notes: "apuntada sin conexión" }], hops: [{ routeId: id, fromZone: A, toZone: B, order: 0, portalSize: 7, expiresAt: inH(2) }] });
    expect(res.applied).toHaveLength(0);
    expect(res.rejected.map((x: { key: { kind: string }; reason: string; server?: unknown }) => [x.key.kind, x.reason, x.server])).toEqual([["route", "stale", undefined], ["hop", "stale", undefined]]);
    expect(await prisma.route.count({ where: { id } })).toBe(0);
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

  it("CONTRIBUTOR: volver a añadir un portal borrado lo deja abierto con los datos nuevos, como en la web", async () => {
    const { ana, map } = await setup(); const r = await route(prisma, map.id, ana.id);
    const { phone } = await member(map.id, "CONTRIBUTOR");
    await prisma.routeHop.update({ where: { id: r.hops[1].id }, data: { deletedAt: new Date() } });
    const t = (await phone.pull()).hops.find((x) => x.id === r.hops[1].id)!;
    // La app no manda `deletedAt` cuando el portal está vivo.
    const again = { ...edit(t), deletedAt: undefined, portalSize: 7, statusNote: "otra vez abierto" };
    const res = await phone.push({ hops: [again] });
    expect(res.applied[0].server).toMatchObject({ deletedAt: null, portalSize: 7, statusNote: "otra vez abierto", expiresAt: again.expiresAt });
    expect(await liveEdges(map.id)).toEqual([`${A}>${B}`, `${B}>${C}`]);
  });

  it("CONTRIBUTOR: con una versión vieja, o con la ruta en la papelera, el portal sigue borrado y no cambia", async () => {
    const { ana, map } = await setup(); const r = await route(prisma, map.id, ana.id);
    const { phone } = await member(map.id, "CONTRIBUTOR"); const before = (await phone.pull()).hops.find((x) => x.id === r.hops[1].id)!;
    await tick(); const at = new Date(); await prisma.routeHop.update({ where: { id: r.hops[1].id }, data: { deletedAt: at } });
    expect((await phone.push({ hops: [{ ...edit(before), deletedAt: undefined, portalSize: 7 }] })).rejected[0].reason).toBe("stale");
    await prisma.route.update({ where: { id: r.id }, data: { deletedAt: new Date() } });
    const t = (await phone.pull()).hops.find((x) => x.id === r.hops[1].id)!;
    await phone.push({ hops: [{ ...edit(t), deletedAt: undefined }] });
    expect(await prisma.routeHop.findUniqueOrThrow({ where: { id: r.hops[1].id } })).toMatchObject({ deletedAt: at, portalSize: 20 });
  });
});

describe("hasta 50 portales por ruta", () => {
  it("la web no añade el 51, y un portal en la posición 50 o más se sigue pudiendo editar desde el móvil", async () => {
    const { ana, map, phone } = await setup(); const r = await route(prisma, map.id, ana.id);
    const names = Array.from({ length: 8 }, (_, i) => `Limite-${i}`);
    const zs = await Promise.all(names.map((name) => prisma.zone.upsert({ where: { name }, create: { name, type: "AVALON", tier: 6 }, update: {} })));
    const pairs = zs.flatMap((a) => zs.filter((b) => b.id !== a.id).map((b) => [a.id, b.id]));
    // 47 más: 49 vivos, el último en la posición 60 (se han quitado y puesto portales).
    await prisma.routeHop.createMany({ data: pairs.slice(0, 47).map(([fromZoneId, toZoneId], i) => ({ routeId: r.id, fromZoneId, toZoneId, order: i === 46 ? 60 : i + 2, portalSize: 7, expiresAt: new Date(inH(2)) })) });
    const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route");
    const add = (fromZone: string, toZone: string) => POST(web("POST", { fromZone, toZone, portalSize: 7, expiresAt: inH(2) }), ctx({ clanId: map.id, routeId: r.id }));
    expect((await add(C, names[0])).status).toBe(201);
    expect((await add(C, names[1])).status).toBe(400);
    expect(await prisma.routeHop.count({ where: { routeId: r.id, deletedAt: null } })).toBe(50);
    const last = (await phone.pull()).hops.find((h) => h.order === 61)!;
    expect((await phone.push({ hops: [edit(last)] })).applied).toHaveLength(1);
    // Desde el móvil, igual: ni uno nuevo ni recuperar uno borrado; cambiar uno por otro, sí.
    const extra = { routeId: r.id, fromZone: C, toZone: names[2], order: 62, portalSize: 7 as const, expiresAt: inH(2), status: "ACTIVE" as const };
    const alive = () => prisma.routeHop.count({ where: { routeId: r.id, deletedAt: null } });
    expect((await phone.push({ hops: [extra] })).rejected[0]).toMatchObject({ reason: "stale", server: { id: 0 } }); expect(await alive()).toBe(50);
    const cur = (await phone.pull()).hops.find((h) => h.order === 61)!; await tick();
    const swap = await phone.push({ hops: [extra, { ...edit(cur), deletedAt: new Date().toISOString() }] });
    expect(swap.applied).toHaveLength(2); expect(await alive()).toBe(50);
    const dead = (await phone.pull()).hops.find((h) => h.order === 61)!;
    expect((await phone.push({ hops: [{ ...edit(dead), deletedAt: undefined }] })).rejected[0]).toMatchObject({ reason: "stale", server: { id: dead.id, deletedAt: dead.deletedAt } }); expect(await alive()).toBe(50);
  });
});
