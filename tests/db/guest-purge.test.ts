// Purga de invitados inactivos con el mismo borrado que una cuenta normal,
// y limpieza de las solicitudes de borrado a los 7 meses de cerrarse.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, personalMap, joinByLink, route } from "./deletion-fixtures";
import { runBackgroundJobs } from "./background-jobs";

vi.mock("@/lib/account-deletion/delete-account", async (orig) => {
  const m = await orig<typeof import("@/lib/account-deletion/delete-account")>();
  return { ...m, deleteAccount: vi.fn(m.deleteAccount), restampAfterCommit: vi.fn(m.restampAfterCommit) };
});
process.env.AUTH_SECRET = "test-secret-for-guest-purge-0123456789ab";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let guest: typeof import("@/lib/guest");
let del: typeof import("@/lib/account-deletion/delete-account");
let reqs: typeof import("@/lib/account-deletion/requests");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  guest = await import("@/lib/guest");
  del = await import("@/lib/account-deletion/delete-account");
  reqs = await import("@/lib/account-deletion/requests");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const DAY = 864e5;
async function idleGuest(daysIdle = 31) {
  const g = await guest.createGuestUser();
  await prisma.user.update({ where: { id: g.id }, data: { lastSeenAt: new Date(Date.now() - daysIdle * DAY) } });
  return g;
}

describe("purga de invitados inactivos", () => {
  it("un invitado que entró en un mapa de otro se purga: su ruta va a la papelera y su auditoría queda sin nombre", async () => {
    const bea = await discordUser(prisma, "bea"); const beaMap = await personalMap(prisma, bea.id);
    const g = await idleGuest();
    await joinByLink(prisma, beaMap.id, bea.id, g.id);
    await prisma.auditLog.create({ data: { clanId: beaMap.id, userId: g.id, action: "MEMBER_ROLE_SYNCED", details: { via: "share", role: "EDITOR" } } });
    const r = await route(prisma, beaMap.id, g.id, { notes: "ruta del invitado" });
    const own = await personalMap(prisma, g.id);
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: g.id } })).toBeNull();
    expect(await prisma.clan.findUnique({ where: { id: own.id } })).toBeNull();
    const trashed = await prisma.route.findUniqueOrThrow({ where: { id: r.id }, include: { createdBy: true } });
    expect(trashed.deletedAt).not.toBeNull(); expect(trashed.notes).toBeNull(); expect(trashed.createdBy.discordId).toBe("deleted-user");
    expect(await prisma.auditLog.count({ where: { clanId: beaMap.id, userId: g.id } })).toBe(0);
    expect(await prisma.clan.findUnique({ where: { id: beaMap.id } })).not.toBeNull();
  });

  it("un fallo con un invitado no para a los demás, y a la siguiente pasada se reintenta", async () => {
    const first = await idleGuest(40); const second = await idleGuest(35);
    await prisma.user.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 50 * DAY) } }); // el primero en el orden fijo
    await prisma.user.update({ where: { id: second.id }, data: { createdAt: new Date(Date.now() - 45 * DAY) } });
    vi.mocked(del.deleteAccount).mockImplementationOnce(async () => { throw new Error("fallo de prueba"); });
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: first.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: second.id } })).toBeNull();
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: first.id } })).toBeNull();
  });

  it("un invitado con solicitud de borrado pendiente no se purga: su borrado pasa por la ejecución manual", async () => {
    const g = await idleGuest();
    await reqs.createDeletionRequest(prisma, { userId: g.id, via: "app" });
    expect(await guest.purgeIdleGuests()).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: g.id } })).not.toBeNull();
    await reqs.cancelPendingRequest(prisma, g.id);
    expect(await guest.purgeIdleGuests()).toBe(1);
  });

  it("un invitado que vuelve a usar su mapa mientras se purga a otro no se borra", async () => {
    const { touchMapOwner } = await import("@/lib/guest-activity");
    const first = await idleGuest(40); const back = await idleGuest(35);
    await prisma.user.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 50 * DAY) } });
    await prisma.user.update({ where: { id: back.id }, data: { createdAt: new Date(Date.now() - 45 * DAY) } });
    const map = await personalMap(prisma, back.id);
    await prisma.clan.update({ where: { id: map.id }, data: { updatedAt: new Date(Date.now() - 35 * DAY) } });
    // Los dos están ya elegidos; al terminar con el primero, alguien abre el mapa del segundo.
    vi.mocked(del.restampAfterCommit).mockImplementationOnce(async (_db, r) => { await touchMapOwner(map.id); return r.stamp; });
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: first.id } })).toBeNull();
    expect(await prisma.user.findUnique({ where: { id: back.id } })).not.toBeNull();
    expect(await prisma.clan.findUnique({ where: { id: map.id } })).not.toBeNull();
  });

  it("una solicitud de borrado que llega durante la purga también la frena", async () => {
    const first = await idleGuest(40); const asks = await idleGuest(35);
    await prisma.user.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 50 * DAY) } });
    vi.mocked(del.restampAfterCommit).mockImplementationOnce(async (_db, r) => { await reqs.createDeletionRequest(prisma, { userId: asks.id, via: "web" }); return r.stamp; });
    expect(await guest.purgeIdleGuests()).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: asks.id } })).not.toBeNull();
    await reqs.cancelPendingRequest(prisma, asks.id);
    expect(await guest.purgeIdleGuests()).toBe(1);
  });

  it("deja a los invitados activos y a las cuentas reales", async () => {
    const fresh = await guest.createGuestUser(); const real = await discordUser(prisma, "real");
    await prisma.user.update({ where: { id: real.id }, data: { lastSeenAt: new Date(0) } });
    expect(await guest.purgeIdleGuests()).toBe(0);
    expect(await prisma.user.findUnique({ where: { id: fresh.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: real.id } })).not.toBeNull();
  });
});

describe("limpieza de solicitudes cerradas", () => {
  const closed = (status: string, daysAgo: number) => prisma.accountDeletionRequest.create({ data: {
    userId: "cusuario00000000000000000", isGuest: false, via: "app", deviceId: "cdispositivo0000000000000", deadline: new Date(),
    status, closedAt: new Date(Date.now() - daysAgo * DAY), tokenHashes: ["a".repeat(64)], summary: { routesTrashed: 2 },
  } });

  it("a los 7 meses (212 días) de cerrarse pierde la cuenta, el dispositivo y las huellas; quedan fechas y recuentos", async () => {
    const old = await closed("DONE", 213); const oldCancelled = await closed("CANCELLED", 300); const recent = await closed("DONE", 211);
    const u = await discordUser(prisma, "pend");
    const pending = (await reqs.createDeletionRequest(prisma, { userId: u.id, via: "web" })).request;
    expect(reqs.RECORD_KEEP_DAYS).toBe(212); expect(reqs.RECORD_KEEP_MS).toBe(212 * DAY);
    expect(await reqs.scrubClosedRequests(prisma)).toBe(2);
    for (const id of [old.id, oldCancelled.id]) {
      const row = await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id } });
      expect(row).toMatchObject({ userId: null, deviceId: null, tokenHashes: null, summary: { routesTrashed: 2 } });
      expect(row.closedAt).not.toBeNull();
    }
    expect((await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: recent.id } })).userId).not.toBeNull();
    expect((await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: pending.id } })).userId).toBe(u.id);
    expect(await reqs.scrubClosedRequests(prisma)).toBe(0);
  });

  it("la tarea de fondo del servidor la ejecuta", async () => {
    const old = await closed("GONE", 300);
    await runBackgroundJobs();
    expect((await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: old.id } })).userId).toBeNull();
  });
});
