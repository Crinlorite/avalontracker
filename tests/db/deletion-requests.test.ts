// Solicitudes de borrado de cuenta: como mucho una pendiente por cuenta; anular y volver a pedir.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb } from "./setup";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let reqs: typeof import("@/lib/account-deletion/requests");
let ghost: typeof import("@/lib/account-deletion/ghost");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  reqs = await import("@/lib/account-deletion/requests");
  ghost = await import("@/lib/account-deletion/ghost");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
const user = (isGuest = false) => prisma.user.create({ data: {
  discordId: isGuest ? `guest_t${++seq}` : String(BigInt("720000000000000000") + BigInt(++seq)),
  discordUsername: isGuest ? "Guest" : `u${seq}`, email: `u${seq}@x.test`, isGuest,
} });
const NOW = new Date("2026-11-30T19:44:00Z");

describe("solicitud de borrado", () => {
  it("crea una pendiente con el plazo de 14 días y los datos del dispositivo que la pidió", async () => {
    const u = await user();
    const device = await prisma.deviceToken.create({ data: { userId: u.id, name: "Pixel", tokenHash: `h${seq}`, createdAt: new Date("2026-11-27T10:00:00Z") } });
    const { request, created } = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "app", deviceId: device.id, now: NOW });
    expect(created).toBe(true);
    expect(request).toMatchObject({ userId: u.id, pendingKey: u.id, isGuest: false, via: "app", deviceId: device.id, status: "PENDING", closedAt: null, tokenHashes: null, summary: null });
    expect(request.requestedAt.toISOString()).toBe("2026-11-30T19:44:00.000Z");
    expect(request.deadline.toISOString()).toBe("2026-12-14T22:59:59.999Z");
    expect(request.deviceSince?.toISOString()).toBe("2026-11-27T10:00:00.000Z");
    expect(reqs.publicRequest(request)).toEqual({ id: request.id, status: "pending", requestedAt: "2026-11-30T19:44:00.000Z", deadline: "2026-12-14T22:59:59.999Z" });
    expect(reqs.REQUEST_ID_RE.test(request.id)).toBe(true);
  });

  it("un dispositivo de otra cuenta no se apunta; un invitado queda marcado como invitado", async () => {
    const u = await user(true); const other = await user();
    const foreign = await prisma.deviceToken.create({ data: { userId: other.id, name: "ajeno", tokenHash: `h${seq}` } });
    const { request } = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "web", deviceId: foreign.id });
    expect(request).toMatchObject({ isGuest: true, via: "web", deviceId: null, deviceSince: null });
  });

  it("pedir otra vez devuelve la misma, también en paralelo", async () => {
    const u = await user();
    const [a, b] = await Promise.all([
      reqs.createDeletionRequest(prisma, { userId: u.id, via: "app" }),
      reqs.createDeletionRequest(prisma, { userId: u.id, via: "app" }),
    ]);
    const c = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "web" });
    expect([a.created, b.created].sort()).toEqual([false, true]); expect(c.created).toBe(false);
    expect(new Set([a, b, c].map((x) => x.request.id)).size).toBe(1);
    expect(await prisma.accountDeletionRequest.count({ where: { userId: u.id } })).toBe(1);
    expect((await reqs.getPendingRequest(prisma, u.id))?.id).toBe(a.request.id);
    expect(await reqs.hasPendingDeletion(prisma, u.id)).toBe(true);
  });

  it("anular cierra la pendiente y deja volver a pedir", async () => {
    const u = await user();
    const first = (await reqs.createDeletionRequest(prisma, { userId: u.id, via: "app" })).request;
    expect(await reqs.cancelPendingRequest(prisma, u.id, NOW)).toBe(true);
    expect(await reqs.cancelPendingRequest(prisma, u.id)).toBe(false);
    expect(await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: first.id } })).toMatchObject({ status: "CANCELLED", pendingKey: null, closedAt: NOW });
    expect(await reqs.getPendingRequest(prisma, u.id)).toBeNull();
    expect(await reqs.hasPendingDeletion(prisma, u.id)).toBe(false);
    const again = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "app" });
    expect(again.created).toBe(true); expect(again.request.id).not.toBe(first.id);
    expect(await reqs.cancelRequestById(prisma, again.request.id)).toBe(true);
    expect(await reqs.cancelRequestById(prisma, again.request.id)).toBe(false);
  });

  it("la cuenta fantasma y una cuenta que no existe no pueden pedir", async () => {
    const g = await ghost.ensureGhost(prisma);
    expect((await ghost.ensureGhost(prisma)).id).toBe(g.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: g.id } })).discordId).toBe(ghost.DELETED_USER_DISCORD_ID);
    await expect(reqs.createDeletionRequest(prisma, { userId: g.id, via: "web" })).rejects.toBeInstanceOf(reqs.NoAccountError);
    await expect(reqs.createDeletionRequest(prisma, { userId: "cnoexiste000000000000000000", via: "web" })).rejects.toBeInstanceOf(reqs.NoAccountError);
    expect(await prisma.accountDeletionRequest.count({ where: { userId: g.id } })).toBe(0);
  });
});
