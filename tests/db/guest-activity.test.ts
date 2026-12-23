// Qué cuenta como actividad de un invitado para la purga de los 30 días: usar la app o la web, y que otras personas
// usen su mapa por un enlace de edición.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, joinByLink, personalMap, route, zones } from "./deletion-fixtures";

const session = { current: null as null | { user: { id: string; isGuest?: boolean } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-guest-activity-0123456789";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let guest: typeof import("@/lib/guest");
const DAY = 864e5;
const DAY0 = new Date("2026-11-01T10:00:00.000Z").getTime();
const onDay = (d: number) => vi.setSystemTime(new Date(DAY0 + d * DAY));

beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  guest = await import("@/lib/guest");
  await zones(prisma);
  vi.useFakeTimers({ toFake: ["Date"] });
}, 120_000);
afterAll(async () => { vi.useRealTimers(); await prisma?.$disconnect(); await db?.stop(); });

const ctx = <T,>(params: T) => ({ params: Promise.resolve(params) });
const seen = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).lastSeenAt!.getTime();
async function listRoutes(clanId: string) {
  const { GET } = await import("@/app/api/clans/[clanId]/routes/route");
  return GET(new Request("http://t/x"), ctx({ clanId }));
}

describe("actividad de un invitado en la web", () => {
  it("abrir el mapa cuenta como uso: a los 31 días sigue ahí", async () => {
    onDay(0);
    const g = await guest.createGuestUser(); const map = await personalMap(prisma, g.id);
    session.current = { user: { id: g.id, isGuest: true } };
    for (const d of [5, 12, 20]) { onDay(d); expect((await listRoutes(map.id)).status).toBe(200); }
    expect(await seen(g.id)).toBe(DAY0 + 20 * DAY);
    onDay(31);
    expect(await guest.purgeIdleGuests()).toBe(0);
    expect(await prisma.clan.findUnique({ where: { id: map.id } })).not.toBeNull();
    // Y sin volver a usarla, a los 30 días de la última vez, sí se borra.
    onDay(51);
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: g.id } })).toBeNull();
  });

  it("como mucho una escritura por hora, y a una cuenta de Discord no se le apunta", async () => {
    onDay(60);
    const g = await guest.createGuestUser(); const map = await personalMap(prisma, g.id);
    session.current = { user: { id: g.id, isGuest: true } };
    vi.setSystemTime(new Date(DAY0 + 60 * DAY + 30 * 60_000));
    await listRoutes(map.id);
    expect(await seen(g.id)).toBe(DAY0 + 60 * DAY);
    vi.setSystemTime(new Date(DAY0 + 60 * DAY + 61 * 60_000));
    await listRoutes(map.id);
    expect(await seen(g.id)).toBe(DAY0 + 60 * DAY + 61 * 60_000);
    const ana = await discordUser(prisma, "ana"); const hers = await personalMap(prisma, ana.id);
    session.current = { user: { id: ana.id } };
    expect((await listRoutes(hers.id)).status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.id } })).lastSeenAt).toBeNull();
  });

  it("el mapa de un invitado que mantienen otros no se purga, tampoco si sus rutas ya se han barrido", async () => {
    onDay(95); await guest.purgeIdleGuests(); // fuera los de las pruebas anteriores
    onDay(100);
    const g = await guest.createGuestUser(); const map = await personalMap(prisma, g.id);
    const bea = await discordUser(prisma, "bea"); await joinByLink(prisma, map.id, g.id, bea.id);
    onDay(125);
    const r = await route(prisma, map.id, bea.id);
    onDay(131);
    expect(await guest.purgeIdleGuests()).toBe(0);
    // Las rutas caducadas desaparecen a los 7 días; queda la línea de auditoría de quien la creó.
    await prisma.route.delete({ where: { id: r.id } });
    await prisma.auditLog.create({ data: { clanId: map.id, userId: bea.id, action: "ROUTE_CREATE", targetId: r.id, createdAt: new Date(DAY0 + 125 * DAY) } });
    expect(await guest.purgeIdleGuests()).toBe(0);
    onDay(156);
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.clan.findUnique({ where: { id: map.id } })).toBeNull();
  });

  it("que otras personas lo abran cuenta como uso, con cuenta o por el enlace de ver", async () => {
    onDay(200); await guest.purgeIdleGuests();
    const mk = async () => { const g = await guest.createGuestUser(); return { g, map: await personalMap(prisma, g.id) }; };
    const [opened, linked, idle] = [await mk(), await mk(), await mk()];
    const cris = await discordUser(prisma, "cris"); await joinByLink(prisma, opened.map.id, opened.g.id, cris.id);
    const stranger = await discordUser(prisma, "ajena");
    const { createShare } = await import("@/lib/map-shares");
    const { token } = await createShare(linked.map.id, "VIEWER", linked.g.id);
    const share = await import("@/app/api/v1/shares/[token]/route");
    onDay(220);
    session.current = { user: { id: cris.id } };
    expect((await listRoutes(opened.map.id)).status).toBe(200);
    expect((await share.GET(new Request("http://t/x"), ctx({ token }))).status).toBe(200);
    // A quien no tiene acceso se le niega, y no cuenta.
    session.current = { user: { id: stranger.id } };
    expect((await listRoutes(idle.map.id)).status).toBe(403);
    onDay(231);
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.clan.findUnique({ where: { id: idle.map.id } })).toBeNull();
    onDay(251);
    expect(await guest.purgeIdleGuests()).toBe(2);
  });
});
