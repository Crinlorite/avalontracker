// Ejecutar una solicitud de borrado: borrar la cuenta y cerrar la solicitud en una sola transacción.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import crypto from "node:crypto";
import { startTestDb } from "./setup";
import { scenario } from "./deletion-fixtures";

vi.mock("@/lib/account-deletion/delete-account", async (orig) => {
  const m = await orig<typeof import("@/lib/account-deletion/delete-account")>();
  return { ...m, deleteAccount: vi.fn(m.deleteAccount) };
});
process.env.AUTH_SECRET = "test-secret-for-deletion-run-0123456789ab";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
let guest: typeof import("@/lib/guest");
let reqs: typeof import("@/lib/account-deletion/requests");
let del: typeof import("@/lib/account-deletion/delete-account");
let run: typeof import("@/lib/account-deletion/run");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  guest = await import("@/lib/guest");
  reqs = await import("@/lib/account-deletion/requests");
  del = await import("@/lib/account-deletion/delete-account");
  run = await import("@/lib/account-deletion/run");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const sha = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const rowOf = (id: string) => prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id } });

describe("runDeletionRequest", () => {
  it("borra la cuenta y cierra la solicitud como DONE, con resumen y huellas de sus dispositivos; nada de Bea cambia", async () => {
    const s = await scenario(prisma);
    const live = await dt.createDeviceToken(s.ana.id, "Pixel nuevo");
    const revoked = await dt.createDeviceToken(s.ana.id, "Pixel viejo"); await dt.revokeDeviceToken(s.ana.id, revoked.deviceId);
    const { request } = await reqs.createDeletionRequest(prisma, { userId: s.ana.id, via: "app", deviceId: live.deviceId });
    const bea = async () => JSON.stringify([
      await prisma.user.findUnique({ where: { id: s.bea.id } }),
      await prisma.deviceToken.findMany({ where: { userId: s.bea.id } }),
      await prisma.route.findUnique({ where: { id: s.bOwn.id }, include: { hops: true } }),
      await prisma.clan.findUnique({ where: { id: s.beaMap.id } }),
    ]);
    const before = await bea();
    const out = await run.runDeletionRequest(prisma, request.id);
    expect(out.status).toBe("DONE"); expect(out.summary?.routesTrashed).toBe(2);
    const row = await rowOf(request.id);
    expect(row).toMatchObject({ status: "DONE", pendingKey: null, userId: s.ana.id, summary: out.summary });
    expect(row.closedAt?.getTime()).toBe(out.closedAt.getTime());
    expect([...(row.tokenHashes as string[])].sort()).toEqual([sha(live.token), sha(revoked.token), `h-${s.ana.id}`].sort());
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).toBeNull();
    expect(await bea()).toBe(before);
  });

  it("una cuenta vacía (invitado recién creado) se borra y el resumen es todo ceros", async () => {
    const g = await guest.createGuestUser(); const t = await dt.createDeviceToken(g.id, "iPhone");
    const { request } = await reqs.createDeletionRequest(prisma, { userId: g.id, via: "app", deviceId: t.deviceId });
    const out = await run.runDeletionRequest(prisma, request.id);
    expect(out.status).toBe("DONE");
    expect(out.summary).toEqual({
      personalMaps: 0, personalMapRoutes: 0, routesTrashed: 0, hopsTrashed: 0, routeNotesCleared: 0, hopNotesCleared: 0,
      anchorNotesCleared: 0, disabledByCleared: 0, statusSetByCleared: 0, auditLines: 0, shareLinks: 0, discordClans: 0, devices: 1, memberships: 0,
    });
    expect(await prisma.user.findUnique({ where: { id: g.id } })).toBeNull();
    expect((await rowOf(request.id)).tokenHashes).toEqual([sha(t.token)]);
  });

  it("sobre una solicitud anulada, ya ejecutada o que no existe no hace nada", async () => {
    const s = await scenario(prisma);
    const { request } = await reqs.createDeletionRequest(prisma, { userId: s.ana.id, via: "web" });
    await reqs.cancelPendingRequest(prisma, s.ana.id);
    await expect(run.runDeletionRequest(prisma, request.id)).rejects.toBeInstanceOf(run.NotPendingError);
    await expect(run.runDeletionRequest(prisma, "cnoexiste000000000000000000")).rejects.toBeInstanceOf(run.NotPendingError);
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
    expect((await rowOf(request.id)).status).toBe("CANCELLED");
    const second = (await reqs.createDeletionRequest(prisma, { userId: s.ana.id, via: "web" })).request;
    await run.runDeletionRequest(prisma, second.id);
    await expect(run.runDeletionRequest(prisma, second.id)).rejects.toBeInstanceOf(run.NotPendingError);
    expect((await rowOf(second.id)).status).toBe("DONE");
  });

  it("si la cuenta ya no existe, la cierra como GONE", async () => {
    const g = await guest.createGuestUser();
    const { request } = await reqs.createDeletionRequest(prisma, { userId: g.id, via: "app" });
    await prisma.user.delete({ where: { id: g.id } });
    const out = await run.runDeletionRequest(prisma, request.id);
    expect(out).toMatchObject({ status: "GONE", summary: null });
    const row = await rowOf(request.id);
    expect(row).toMatchObject({ status: "GONE", pendingKey: null, summary: null, tokenHashes: null });
    expect(row.closedAt).not.toBeNull();
  });

  it("si el borrado falla a medias, no queda nada hecho y la solicitud sigue pendiente", async () => {
    const s = await scenario(prisma);
    const { request } = await reqs.createDeletionRequest(prisma, { userId: s.ana.id, via: "web" });
    vi.mocked(del.deleteAccount).mockImplementationOnce(async (tx, userId) => {
      await tx.clan.deleteMany({ where: { createdById: userId, kind: "PERSONAL" } }); // hace parte del trabajo…
      throw new Error("fallo de prueba");                                              // …y falla
    });
    await expect(run.runDeletionRequest(prisma, request.id)).rejects.toThrow("fallo de prueba");
    expect(await rowOf(request.id)).toMatchObject({ status: "PENDING", pendingKey: s.ana.id, closedAt: null });
    expect(await prisma.clan.findUnique({ where: { id: s.personal.id } })).not.toBeNull();
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
  });

  it("lo borrado queda sellado para la sincronización por delante del commit", async () => {
    const s = await scenario(prisma);
    const { request } = await reqs.createDeletionRequest(prisma, { userId: s.ana.id, via: "web" });
    await run.runDeletionRequest(prisma, request.id);
    const after = Date.now();
    expect((await prisma.route.findUniqueOrThrow({ where: { id: s.aInGuild.id } })).updatedAt.getTime()).toBeGreaterThanOrEqual(after);
  });
});
