// Dos personas (o la web y la app) tocando a la vez las rutas de un mapa: nadie pierde
// lo que ha guardado, y lo que se confirma llega a los demás dispositivos.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { startTestDb, realPostgres } from "./setup";

vi.mock("@/lib/vigil-bot-client", () => ({
  fetchUserRoleFromBot: vi.fn(), fetchGuildHealth: vi.fn(), fetchUserGuildPermissions: vi.fn(),
  GuildOrMemberNotFoundError: class extends Error {}, BotUnavailableError: class extends Error {},
}));
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
// La auditoría es lo último de cada operación: sirve para pararla justo antes de confirmar.
const gate = vi.hoisted(() => ({ before: null as null | (() => Promise<void>) }));
vi.mock("@/lib/audit", async (orig) => {
  const m = await orig<typeof import("@/lib/audit")>();
  return { ...m, logAudit: vi.fn(async (...a: Parameters<typeof m.logAudit>) => { const g = gate.before; gate.before = null; await g?.(); return m.logAudit(...a); }) };
});
process.env.AUTH_SECRET = "test-secret-for-races-0123456789abcdefgh";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let sync: typeof import("@/lib/sync");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  sync = await import("@/lib/sync");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });
afterEach(() => { gate.before = null; vi.restoreAllMocks(); });

const NAMES = ["Casitos-Atinaum", "Hiles-Izizaum", "Coros-Atinaum", "Siros-Ofurlos"];
const inH = (h: number) => new Date(Date.now() + h * 3600e3);
let seq = 0;
async function mapWithOwner() {
  seq++;
  const u = await prisma.user.create({ data: { discordId: `6000000000000000${seq}`.slice(0, 18), discordUsername: `r${seq}`, email: `r${seq}@x.test` } });
  const clan = await prisma.clan.create({ data: { name: `races-${seq}`, kind: "PERSONAL", createdById: u.id } });
  await prisma.clanMember.create({ data: { userId: u.id, clanId: clan.id, appRole: "ADMIN", roleSource: "personal:owner" } });
  const z = await Promise.all(NAMES.map((name) => prisma.zone.upsert({ where: { name }, create: { name, type: "AVALON", tier: 6 }, update: {} })));
  session.current = { user: { id: u.id } };
  // Ruta por zonas (índices de NAMES), un salto entre cada dos.
  const route = (path: number[], expires: Date = inH(2)) => prisma.route.create({
    data: { clanId: clan.id, createdById: u.id, hops: { create: path.slice(1).map((to, i) => ({ order: i, fromZoneId: z[path[i]].id, toZoneId: z[to].id, portalSize: 7, expiresAt: expires })) } },
    include: { hops: { orderBy: { order: "asc" } } },
  });
  return { u, clan, route };
}
const ctx = (clanId: string, routeId = "") => ({ params: Promise.resolve({ clanId, routeId }) });
const hopCtx = (clanId: string, routeId: string, hopId: number) => ({ params: Promise.resolve({ clanId, routeId, hopId: String(hopId) }) });
const json = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request("http://t/x", { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

const routes = () => import("@/app/api/clans/[clanId]/routes/route");
const routeApi = () => import("@/app/api/clans/[clanId]/routes/[routeId]/route");
const hopApi = () => import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
const mergeApi = () => import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route");
const restoreApi = () => import("@/app/api/clans/[clanId]/routes/[routeId]/restore/route");

describe("fusionar", () => {
  it("dos fusiones a la vez en sentidos opuestos: entra una y los saltos siguen en el mapa", async () => {
    const { POST } = await mergeApi();
    const { clan, route } = await mapWithOwner();
    const ab = await route([0, 1]); const bc = await route([1, 2]);
    const res = await Promise.all([
      POST(json("POST", { sourceRouteId: bc.id, position: "append" }), ctx(clan.id, ab.id)),
      POST(json("POST", { sourceRouteId: ab.id, position: "prepend" }), ctx(clan.id, bc.id)),
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 404]);
    const alive = await prisma.route.findMany({ where: { clanId: clan.id, deletedAt: null }, include: { hops: { where: { deletedAt: null } } } });
    expect(alive).toHaveLength(1);
    expect(alive[0].hops.map((h) => h.id).sort()).toEqual([ab.hops[0].id, bc.hops[0].id].sort());
  });

  it("cada salto queda con su posición, también si antes se borró alguno (los avisos del móvil van por posición)", async () => {
    const { POST } = await mergeApi(); const { DELETE } = await hopApi();
    for (const position of ["append", "prepend"] as const) {
      const { clan, route } = await mapWithOwner();
      const target = position === "append" ? await route([0, 1, 2]) : await route([2, 3]);
      const source = position === "append" ? await route([2, 3]) : await route([0, 1, 2]);
      const long = position === "append" ? target : source;
      expect((await DELETE(json("DELETE"), hopCtx(clan.id, long.id, long.hops[0].id))).status).toBe(204);
      expect((await POST(json("POST", { sourceRouteId: source.id, position }), ctx(clan.id, target.id))).status).toBe(200);
      const hops = await prisma.routeHop.findMany({ where: { routeId: target.id, deletedAt: null }, orderBy: { order: "asc" }, include: { toZone: true } });
      expect(hops.map((h) => [h.order, h.toZone.name])).toEqual([[0, NAMES[2]], [1, NAMES[3]]]);
    }
  });

  it("un salto añadido a la ruta origen mientras se fusiona no se queda en la papelera", async () => {
    const { POST: merge } = await mergeApi();
    const { POST: append } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route");
    const { clan, route } = await mapWithOwner();
    const ab = await route([0, 1]); const bc = await route([1, 2]);
    const [m, a] = await Promise.all([
      merge(json("POST", { sourceRouteId: bc.id }), ctx(clan.id, ab.id)),
      append(json("POST", { fromZone: NAMES[2], toZone: NAMES[3], portalSize: 7, expiresAt: inH(3).toISOString() }), ctx(clan.id, bc.id)),
    ]);
    expect(m.status).toBe(200);
    const lost = await prisma.routeHop.count({ where: { deletedAt: null, route: { clanId: clan.id, deletedAt: { not: null } } } });
    expect(lost).toBe(0);
    const alive = await prisma.routeHop.count({ where: { deletedAt: null, route: { clanId: clan.id, deletedAt: null } } });
    expect(alive).toBe(a.status === 201 ? 3 : 2);
  });
});

describe("tiempo de un portal", () => {
  it("dos personas suman tiempo al mismo portal: se suman las dos", async () => {
    const { PATCH } = await hopApi();
    const { clan, route } = await mapWithOwner();
    const until = inH(1); const r = await route([0, 1], until);
    const res = await Promise.all([120, 30].map((addMinutes) => PATCH(json("PATCH", { addMinutes }), hopCtx(clan.id, r.id, r.hops[0].id))));
    expect(res.map((x) => x.status)).toEqual([200, 200]);
    const hop = await prisma.routeHop.findUniqueOrThrow({ where: { id: r.hops[0].id } });
    expect(hop.expiresAt.getTime()).toBe(until.getTime() + 150 * 60_000);
  });

  it("muchos cambios y bajadas a la vez no se bloquean entre sí ni pierden ninguno", async () => {
    const { PATCH } = await hopApi();
    const { clan, route } = await mapWithOwner(); const until = inH(1); const r = await route([0, 1], until);
    const res = await Promise.all(Array.from({ length: 40 }, (_, i) => i % 2
      ? sync.pullChanges(clan.id, null).then(() => 200)
      : PATCH(json("PATCH", { addMinutes: 1 }), hopCtx(clan.id, r.id, r.hops[0].id)).then((x) => x.status)));
    expect(new Set(res)).toEqual(new Set([200]));
    expect((await prisma.routeHop.findUniqueOrThrow({ where: { id: r.hops[0].id } })).expiresAt.getTime()).toBe(until.getTime() + 20 * 60_000);
  });

  it("un portal ya caducado cuenta desde ahora, y no se mezcla con una hora fija", async () => {
    const { PATCH } = await hopApi();
    const { clan, route } = await mapWithOwner();
    const r = await route([0, 1], inH(-1)); const before = Date.now();
    expect((await PATCH(json("PATCH", { addMinutes: 30 }), hopCtx(clan.id, r.id, r.hops[0].id))).status).toBe(200);
    const hop = await prisma.routeHop.findUniqueOrThrow({ where: { id: r.hops[0].id } });
    expect(hop.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 30 * 60_000);
    expect(hop.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60_000);
    for (const bad of [{ addMinutes: 30, expiresAt: inH(1).toISOString() }, { addMinutes: 0 }, { addMinutes: -5 }, { addMinutes: 100_000 }]) {
      expect((await PATCH(json("PATCH", bad), hopCtx(clan.id, r.id, r.hops[0].id))).status).toBe(400);
    }
  });

  it("dar tiempo a un portal marcado como caducado lo deja abierto; el resto de estados no cambia", async () => {
    const { PATCH } = await hopApi();
    const { clan, route } = await mapWithOwner(); const r = await route([0, 1, 2], inH(-1)); const [a, b] = r.hops;
    const patch = async (id: number, body: object) => { expect((await PATCH(json("PATCH", body), hopCtx(clan.id, r.id, id))).status).toBe(200); return (await prisma.routeHop.findUniqueOrThrow({ where: { id } })).status; };
    for (const more of [{ addMinutes: 30 }, { expiresAt: inH(2).toISOString() }]) {
      await prisma.routeHop.update({ where: { id: a.id }, data: { status: "EXPIRED", expiresAt: inH(-1) } });
      expect(await patch(a.id, more)).toBe("ACTIVE");
    }
    await prisma.routeHop.update({ where: { id: a.id }, data: { status: "EXPIRED", expiresAt: inH(-1) } });
    expect(await patch(a.id, { statusNote: "cerrado" })).toBe("EXPIRED");
    expect(await patch(a.id, { expiresAt: inH(-0.5).toISOString() })).toBe("EXPIRED");
    await prisma.routeHop.update({ where: { id: b.id }, data: { status: "COLLAPSED" } });
    expect(await patch(b.id, { addMinutes: 30 })).toBe("COLLAPSED");
  });

  it("ampliar el último portal mientras el listado caduca la ruta: la ruta se queda", async () => {
    const { GET } = await routes(); const { PATCH } = await hopApi();
    const { clan, route } = await mapWithOwner();
    const r = await route([0, 1], inH(-0.01));
    // El listado ya ha visto la ruta caducada cuando llega la ampliación.
    const find = prisma.route.findMany.bind(prisma.route);
    vi.spyOn(prisma.route, "findMany").mockImplementationOnce(((a: Parameters<typeof find>[0]) => (async () => {
      const seen = await find(a);
      expect(seen).toHaveLength(1);
      expect((await PATCH(json("PATCH", { expiresAt: inH(2).toISOString() }), hopCtx(clan.id, r.id, r.hops[0].id))).status).toBe(200);
      return seen;
    })()) as never);
    const list = await (await GET(new Request("http://t/x"), ctx(clan.id))).json();
    expect(list.routes.map((x: { id: string }) => x.id)).toEqual([r.id]);
    expect(await prisma.route.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "ACTIVE", deletedAt: null });
  });
});

describe("If-Match", () => {
  it("dos ediciones a la vez con la misma versión: entra una y la otra recibe 409", async () => {
    const { PATCH } = await routeApi();
    const { clan, route } = await mapWithOwner(); const r = await route([0, 1]);
    const res = await Promise.all(["nota A", "nota B"].map((notes) => PATCH(json("PATCH", { notes }, { "if-match": "v=1" }), ctx(clan.id, r.id))));
    expect(res.map((x) => x.status).sort()).toEqual([200, 409]);
    expect((await prisma.route.findUniqueOrThrow({ where: { id: r.id } })).version).toBe(2);
  });
});

describe("borrar y restaurar", () => {
  const push = (clanId: string, userId: string, r: Record<string, unknown>) =>
    sync.applyChanges(clanId, userId, sync.pushSchema.parse({ routes: [r], hops: [] }), "ADMIN");
  const current = (id: string) => prisma.route.findUniqueOrThrow({ where: { id }, include: { hops: true } });

  it("borrar dos veces en la web y restaurar desde la app: vuelve con sus portales", async () => {
    const { DELETE } = await routeApi();
    const { u, clan, route } = await mapWithOwner(); const r = await route([0, 1, 2]);
    expect((await DELETE(json("DELETE"), ctx(clan.id, r.id))).status).toBe(204);
    const first = (await current(r.id)).deletedAt;
    await new Promise((ok) => setTimeout(ok, 5));
    expect((await DELETE(json("DELETE"), ctx(clan.id, r.id))).status).toBe(204);
    const trashed = await current(r.id);
    expect(trashed.deletedAt).toEqual(first);
    const back = await push(clan.id, u.id, { id: r.id, deletedAt: null, baseUpdatedAt: trashed.updatedAt.toISOString() });
    expect(back.applied).toHaveLength(1);
    expect((await current(r.id)).hops.filter((h) => h.deletedAt === null)).toHaveLength(2);
  });

  it("borrar dos veces desde la app conserva la fecha del primer borrado", async () => {
    const { u, clan, route } = await mapWithOwner(); const r = await route([0, 1, 2]);
    await push(clan.id, u.id, { id: r.id, deletedAt: new Date().toISOString(), baseUpdatedAt: r.updatedAt.toISOString() });
    const first = await current(r.id);
    const again = await push(clan.id, u.id, { id: r.id, deletedAt: inH(0.01).toISOString(), baseUpdatedAt: first.updatedAt.toISOString() });
    expect(again.applied[0].server.deletedAt).toBe(first.deletedAt!.toISOString());
    const trashed = await current(r.id);
    await push(clan.id, u.id, { id: r.id, deletedAt: null, baseUpdatedAt: trashed.updatedAt.toISOString() });
    expect((await current(r.id)).hops.filter((h) => h.deletedAt === null)).toHaveLength(2);
  });

  it("si no se pueden borrar los portales, la ruta tampoco queda borrada", async () => {
    const { DELETE } = await routeApi();
    const { u, clan, route } = await mapWithOwner(); const r = await route([0, 1, 2]);
    await prisma.$executeRawUnsafe(`CREATE FUNCTION no_hops() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER no_hops BEFORE UPDATE ON "RouteHop" FOR EACH ROW EXECUTE FUNCTION no_hops()`);
    try {
      await expect(push(clan.id, u.id, { id: r.id, deletedAt: new Date().toISOString(), baseUpdatedAt: r.updatedAt.toISOString() })).rejects.toThrow();
      expect((await current(r.id)).deletedAt).toBeNull();
      expect((await DELETE(json("DELETE"), ctx(clan.id, r.id))).status).toBe(500);
      expect((await current(r.id)).deletedAt).toBeNull();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER no_hops ON "RouteHop"`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION no_hops()`);
    }
  });
});

describe("recuperar una ruta con todos los portales caducados", () => {
  async function expired() {
    const { GET } = await routes();
    const m = await mapWithOwner(); const r = await m.route([0, 1, 2], inH(-1));
    await GET(new Request("http://t/x"), ctx(m.clan.id)); // el listado la caduca y va a la papelera
    expect(await prisma.route.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: "EXPIRED" });
    const list = async () => (await (await GET(new Request("http://t/x?status=ACTIVE"), ctx(m.clan.id))).json()).routes as { id: string; hops: { expiresAt: string }[] }[];
    return { ...m, r, list };
  }

  it("sin tiempo nuevo no se recupera: se pide, y sigue en la papelera", async () => {
    const { POST } = await restoreApi(); const { GET: trash } = await import("@/app/api/clans/[clanId]/trash/route");
    const { clan, r } = await expired();
    const res = await POST(json("POST", {}), ctx(clan.id, r.id));
    expect(res.status).toBe(409); expect((await res.json()).error.reason).toBe("ROUTE_EXPIRED");
    expect((await (await trash(new Request("http://t/x"), ctx(clan.id))).json()).events).toHaveLength(1);
  });

  it("con tiempo nuevo vuelve al mapa y ahí se queda", async () => {
    const { POST } = await restoreApi();
    const { clan, r, list } = await expired();
    const res = await POST(json("POST", { extendMinutes: 60 }), ctx(clan.id, r.id));
    expect(res.status).toBe(200); expect(await res.json()).toMatchObject({ restored: 2, reactivated: true });
    for (let i = 0; i < 2; i++) {
      const [back] = await list();
      expect(back.id).toBe(r.id); expect(back.hops).toHaveLength(2);
      expect(back.hops.every((h) => new Date(h.expiresAt).getTime() > Date.now() + 59 * 60_000)).toBe(true);
    }
  });

  it("el tiempo nuevo no toca un portal al que aún le queda", async () => {
    const { DELETE } = await routeApi(); const { POST } = await restoreApi();
    const { clan, route } = await mapWithOwner(); const until = inH(5); const r = await route([0, 1], until);
    await DELETE(json("DELETE"), ctx(clan.id, r.id));
    expect((await POST(json("POST", { extendMinutes: 30 }), ctx(clan.id, r.id))).status).toBe(200);
    expect((await prisma.routeHop.findUniqueOrThrow({ where: { id: r.hops[0].id } })).expiresAt).toEqual(until);
  });
});

// Necesita dos conexiones de verdad: la bajada ocurre con la escritura aún sin confirmar.
describe.skipIf(!realPostgres)("bajada durante una escritura sin confirmar", () => {
  async function pullDuring(clanId: string, write: () => Promise<unknown>) {
    let started!: () => void; let release!: () => void;
    const paused = new Promise<void>((ok) => { started = ok; });
    const go = new Promise<void>((ok) => { release = ok; });
    gate.before = async () => { started(); await go; };
    const writing = write();
    await paused;
    const pulling = sync.pullChanges(clanId, new Date(Date.now() - 60e3));
    await new Promise((ok) => setTimeout(ok, 200));
    release();
    await writing;
    const first = await pulling;
    const second = await sync.pullChanges(clanId, new Date(first.serverTime));
    return { first, second };
  }

  it("una fusión llega entera, en esa bajada o en la siguiente", async () => {
    const { POST } = await mergeApi();
    const { clan, route } = await mapWithOwner();
    const ab = await route([0, 1]); const bc = await route([1, 2]);
    const { first, second } = await pullDuring(clan.id, () => POST(json("POST", { sourceRouteId: bc.id }), ctx(clan.id, ab.id)));
    const last = new Map([...first.routes, ...second.routes].map((r) => [r.id, r]));
    expect(last.get(bc.id)!.deletedAt).not.toBeNull();
    const hops = new Map([...first.hops, ...second.hops].map((h) => [h.id, h]));
    expect(hops.get(bc.hops[0].id)!.routeId).toBe(ab.id);
  });
});
