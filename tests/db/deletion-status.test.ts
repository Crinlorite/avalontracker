// /api/v1/deletion-status: confirmación de «cuenta borrada» para un móvil cuyo token ya no vale.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-deletion-status-012345678";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
let reqs: typeof import("@/lib/account-deletion/requests");
let run: typeof import("@/lib/account-deletion/run");
let status: typeof import("@/app/api/v1/deletion-status/route");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  reqs = await import("@/lib/account-deletion/requests");
  run = await import("@/lib/account-deletion/run");
  status = await import("@/app/api/v1/deletion-status/route");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
const user = () => prisma.user.create({ data: { discordId: String(BigInt("750000000000000000") + BigInt(++seq)), discordUsername: `u${seq}`, email: `u${seq}@x.test` } });
const ask = (token?: string, ip = `10.9.0.${seq % 250}`) => status.GET(new Request("http://t/api/v1/deletion-status", {
  headers: { "x-forwarded-for": ip, ...(token ? { authorization: `Bearer ${token}` } : {}) },
}));
async function deleted() {
  const u = await user(); const t = await dt.createDeviceToken(u.id, "Pixel");
  const { request } = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "app", deviceId: t.deviceId });
  await run.runDeletionRequest(prisma, request.id);
  return { token: t.token, row: await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: request.id } }) };
}

describe("estado del borrado para un token que ya no vale", () => {
  it("token de una cuenta borrada → done con la fecha, y nada más", async () => {
    const { token, row } = await deleted();
    const r = await ask(token);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "done", doneAt: row.closedAt!.toISOString() });
  });

  it("token revocado → revoked; si después se borra la cuenta → done", async () => {
    const u = await user(); const old = await dt.createDeviceToken(u.id, "viejo"); const cur = await dt.createDeviceToken(u.id, "nuevo");
    await dt.revokeDeviceToken(u.id, old.deviceId);
    expect(await (await ask(old.token)).json()).toEqual({ status: "revoked" });
    const { request } = await reqs.createDeletionRequest(prisma, { userId: u.id, via: "app", deviceId: cur.deviceId });
    expect(await (await ask(old.token)).json()).toEqual({ status: "revoked" }); // pedir no cambia nada
    await run.runDeletionRequest(prisma, request.id);
    expect((await (await ask(old.token)).json()).status).toBe("done");
    expect((await (await ask(cur.token)).json()).status).toBe("done");
  });

  it("token vivo → active, sin tocar su último uso", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "Pixel");
    expect(await (await ask(t.token)).json()).toEqual({ status: "active" });
    expect((await prisma.deviceToken.findUniqueOrThrow({ where: { id: t.deviceId } })).lastUsedAt).toBeNull();
  });

  it("token inventado, sin Bearer o con sesión web pero sin Bearer → 401", async () => {
    const u = await user(); session.current = { user: { id: u.id } };
    for (const token of ["avt_" + "z".repeat(43), "no-es-un-token", undefined]) {
      const r = await ask(token);
      expect(r.status).toBe(401); expect((await r.json()).error.code).toBe("UNAUTHORIZED");
    }
    session.current = null;
  });

  it("cuando la solicitud ya no guarda las huellas (7 meses), el token deja de reconocerse", async () => {
    const { token, row } = await deleted();
    await prisma.accountDeletionRequest.update({ where: { id: row.id }, data: { closedAt: new Date(Date.now() - 213 * 864e5) } });
    await reqs.scrubClosedRequests(prisma);
    expect((await ask(token)).status).toBe(401);
  });

  it("más de 30 consultas por minuto desde la misma IP → 429", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await ask("avt_" + "y".repeat(43), "10.9.9.9")).status);
    expect(statuses.slice(0, 30).every((s) => s === 401)).toBe(true); expect(statuses[30]).toBe(429);
  });
});
