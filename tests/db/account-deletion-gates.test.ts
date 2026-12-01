// Lo que cae con una cuenta borrada no vuelve: baja por la sincronización como borrado,
// no se restaura, no se edita y el barrido lo elimina a los 7 días.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { scenario, route as makeRoute } from "./deletion-fixtures";

vi.mock("@/lib/vigil-bot-client", () => ({
  fetchUserRoleFromBot: vi.fn(), fetchGuildHealth: vi.fn(), fetchUserGuildPermissions: vi.fn(),
  GuildOrMemberNotFoundError: class extends Error {}, BotUnavailableError: class extends Error {},
}));
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-deletion-gates-0123456789";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
let del: typeof import("@/lib/account-deletion/delete-account");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  del = await import("@/lib/account-deletion/delete-account");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const erase = async (userId: string) => {
  const r = await prisma.$transaction((tx) => del.deleteAccount(tx, userId), { maxWait: 10_000, timeout: 120_000 });
  await del.restampAfterCommit(prisma, r);
};
const api = (url: string, token: string, body?: unknown) => new Request(url, {
  method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const web = (method: string, body?: unknown) => new Request("http://t/x", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const map = (id: string) => ({ params: Promise.resolve({ id }) });
const at = (clanId: string, routeId: string) => ({ params: Promise.resolve({ clanId, routeId }) });
const inH = (h: number) => new Date(Date.now() + h * 3600e3).toISOString();
type Row = { id: string; routeId: string; notes: string | null; deletedAt: string | null; updatedAt: string };

// Bea, dueña de su mapa personal, con token de la app y sesión web. Su móvil ya había
// sincronizado (`first`) cuando se borra la cuenta de Ana, que tenía una ruta en ese mapa.
async function afterErase() {
  const s = await scenario(prisma);
  const bea = await dt.createDeviceToken(s.bea.id, "móvil de Bea");
  const { GET } = await import("@/app/api/v1/maps/[id]/changes/route");
  const first = await (await GET(api("http://t/x", bea.token), map(s.beaMap.id))).json();
  await erase(s.ana.id);
  session.current = { user: { id: s.bea.id } };
  return { s, bea, first, erased: s.aInBeaMap.id };
}

describe("lo borrado con una cuenta", () => {
  it("baja por la sincronización como ruta borrada y sin nota, a un móvil que ya había sincronizado", async () => {
    const { GET } = await import("@/app/api/v1/maps/[id]/changes/route");
    const { s, bea, first, erased } = await afterErase();
    expect(first.routes.find((r: Row) => r.id === erased).notes).toBe("atajo");
    const next = await (await GET(api(`http://t/x?since=${encodeURIComponent(first.serverTime)}`, bea.token), map(s.beaMap.id))).json();
    const row = next.routes.find((r: Row) => r.id === erased);
    expect(row.deletedAt).not.toBeNull(); expect(row.notes).toBeNull();
    const hops = next.hops.filter((h: Row) => h.routeId === erased);
    expect(hops).toHaveLength(2); expect(hops.every((h: Row) => h.deletedAt !== null)).toBe(true);
  });

  it("una subida pendiente que la toca recibe not_in_map y no crea saltos en ella", async () => {
    const { POST } = await import("@/app/api/v1/maps/[id]/changes/route");
    const { s, bea, first, erased } = await afterErase();
    const base = first.routes.find((r: Row) => r.id === erased).updatedAt;
    const res = await (await POST(api("http://t/x", bea.token, {
      routes: [{ id: erased, notes: "vuelve", deletedAt: null, baseUpdatedAt: base }],
      hops: [{ routeId: erased, fromZone: "Casitos-Atinaum", toZone: "Coros-Atinaum", order: 2, portalSize: 7, expiresAt: inH(2), deletedAt: null }],
    }), map(s.beaMap.id))).json();
    expect(res.applied).toHaveLength(0);
    expect(res.rejected.map((r: { reason: string; key: { kind: string } }) => [r.key.kind, r.reason])).toEqual([["route", "not_in_map"], ["hop", "not_in_map"]]);
    const row = await prisma.route.findUniqueOrThrow({ where: { id: erased }, include: { hops: true } });
    expect(row.deletedAt).not.toBeNull(); expect(row.notes).toBeNull(); expect(row.hops).toHaveLength(2);
  });

  it("no se restaura desde la web y la papelera no la enseña; lo que borró Bea sí", async () => {
    const { POST: restore } = await import("@/app/api/clans/[clanId]/routes/[routeId]/restore/route");
    const { DELETE: trashIt } = await import("@/app/api/clans/[clanId]/routes/[routeId]/route");
    const { GET: trash } = await import("@/app/api/clans/[clanId]/trash/route");
    const { s, erased } = await afterErase();
    const mine = await makeRoute(prisma, s.beaMap.id, s.bea.id);
    expect((await trashIt(web("DELETE"), at(s.beaMap.id, mine.id))).status).toBe(204);
    const bin = await (await trash(web("GET"), { params: Promise.resolve({ clanId: s.beaMap.id }) })).json();
    const ids = bin.events.map((e: { routeId: string }) => e.routeId);
    expect(ids).toContain(mine.id); expect(ids).not.toContain(erased);
    expect((await restore(web("POST"), at(s.beaMap.id, erased))).status).toBe(404);
    expect((await prisma.route.findUniqueOrThrow({ where: { id: erased } })).deletedAt).not.toBeNull();
    expect((await restore(web("POST"), at(s.beaMap.id, mine.id))).status).toBe(200);
  });

  it("una ruta en la papelera no se fusiona, no recibe saltos y no se edita", async () => {
    const { POST: merge } = await import("@/app/api/clans/[clanId]/routes/[routeId]/merge/route");
    const { POST: addHop } = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/route");
    const { PATCH: patchRoute } = await import("@/app/api/clans/[clanId]/routes/[routeId]/route");
    const hop = await import("@/app/api/clans/[clanId]/routes/[routeId]/hops/[hopId]/route");
    const { s, erased } = await afterErase();
    const live = await makeRoute(prisma, s.beaMap.id, s.bea.id);
    const erasedHop = (await prisma.routeHop.findFirstOrThrow({ where: { routeId: erased } })).id;
    const hopAt = { params: Promise.resolve({ clanId: s.beaMap.id, routeId: erased, hopId: String(erasedHop) }) };
    const statuses = [
      (await merge(web("POST", { sourceRouteId: erased }), at(s.beaMap.id, live.id))).status,
      (await merge(web("POST", { sourceRouteId: live.id }), at(s.beaMap.id, erased))).status,
      (await addHop(web("POST", { fromZone: "Casitos-Atinaum", toZone: "Coros-Atinaum", portalSize: 7, expiresAt: inH(2) }), at(s.beaMap.id, erased))).status,
      (await patchRoute(web("PATCH", { notes: "otra vez" }), at(s.beaMap.id, erased))).status,
      (await hop.PATCH(web("PATCH", { statusNote: "otra vez" }), hopAt)).status,
      (await hop.DELETE(web("DELETE"), hopAt)).status,
    ];
    expect(statuses).toEqual([404, 404, 404, 404, 404, 404]);
    const row = await prisma.route.findUniqueOrThrow({ where: { id: erased }, include: { hops: true } });
    expect(row.notes).toBeNull(); expect(row.hops).toHaveLength(2); expect(row.hops.every((h) => h.statusNote === null)).toBe(true);
    expect(await prisma.route.findUnique({ where: { id: live.id } })).not.toBeNull();
  });

  it("una ruta viva a nombre de «usuario eliminado» (borrados antiguos) se sincroniza con normalidad", async () => {
    const { POST } = await import("@/app/api/v1/maps/[id]/changes/route");
    const { ensureGhost } = await import("@/lib/account-deletion/ghost");
    const { s, bea } = await afterErase();
    const legacy = await makeRoute(prisma, s.beaMap.id, (await ensureGhost(prisma)).id);
    const res = await (await POST(api("http://t/x", bea.token, { routes: [{ id: legacy.id, notes: "sigue viva", baseUpdatedAt: legacy.updatedAt.toISOString() }], hops: [] }), map(s.beaMap.id))).json();
    expect(res.rejected).toHaveLength(0); expect(res.applied).toHaveLength(1);
  });

  // Va la última: el barrido adelantado 8 días se lleva todo lo que haya en la papelera de la base de pruebas.
  it("el barrido la elimina a los 7 días", async () => {
    const { sweepTrash } = await import("@/lib/trash");
    const { erased } = await afterErase();
    await sweepTrash(new Date(Date.now() + 6 * 864e5));
    expect(await prisma.route.findUnique({ where: { id: erased } })).not.toBeNull();
    await sweepTrash(new Date(Date.now() + 8 * 864e5));
    expect(await prisma.route.findUnique({ where: { id: erased } })).toBeNull();
    expect(await prisma.routeHop.count({ where: { routeId: erased } })).toBe(0);
  });
});
