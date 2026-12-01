// Un invitado con solicitud de borrado pendiente no se fusiona con una cuenta de Discord:
// sus datos no pueden acabar en otra cuenta.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, personalMap } from "./deletion-fixtures";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-merge-block-0123456789ab";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
let guest: typeof import("@/lib/guest");
let reqs: typeof import("@/lib/account-deletion/requests");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  guest = await import("@/lib/guest");
  reqs = await import("@/lib/account-deletion/requests");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const post = (token: string, body: unknown) => new Request("http://t/api/v1/me/merge", {
  method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(body),
});
async function guestWithMap() {
  const g = await guest.createGuestUser();
  const map = await personalMap(prisma, g.id);
  const t = await dt.createDeviceToken(g.id, "móvil del invitado");
  return { g, map, token: t.token };
}

describe("invitado con solicitud de borrado pendiente", () => {
  it("desde la app: la fusión responde 409 DELETION_PENDING y sus mapas siguen siendo suyos; tras anular, se fusiona", async () => {
    const { POST: merge } = await import("@/app/api/v1/me/merge/route");
    const { g, map, token } = await guestWithMap();
    const d = await discordUser(prisma, "dana"); const td = await dt.createDeviceToken(d.id, "móvil de Dana");
    await reqs.createDeletionRequest(prisma, { userId: g.id, via: "app" });
    const blocked = await merge(post(td.token, { guestToken: token }));
    expect(blocked.status).toBe(409); expect((await blocked.json()).error.code).toBe("DELETION_PENDING");
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: map.id } })).createdById).toBe(g.id);
    expect(await prisma.user.findUnique({ where: { id: g.id } })).not.toBeNull();
    expect(await dt.verifyDeviceToken(token)).not.toBeNull();
    expect(await reqs.hasPendingDeletion(prisma, g.id)).toBe(true);
    await reqs.cancelPendingRequest(prisma, g.id);
    expect((await merge(post(td.token, { guestToken: token }))).status).toBe(200);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: map.id } })).createdById).toBe(d.id);
  });

  it("mergeGuestInto devuelve 0 y no mueve nada", async () => {
    const { g, map } = await guestWithMap();
    const d = await discordUser(prisma, "dana");
    await prisma.route.create({ data: { clanId: map.id, createdById: g.id } });
    await reqs.createDeletionRequest(prisma, { userId: g.id, via: "web" });
    expect(await guest.mergeGuestInto(g.id, d.id)).toBe(0);
    expect((await prisma.clan.findUniqueOrThrow({ where: { id: map.id } })).createdById).toBe(g.id);
    expect(await prisma.route.count({ where: { createdById: g.id } })).toBe(1);
    expect(await prisma.clanMember.count({ where: { userId: g.id } })).toBe(1);
    expect(await prisma.user.findUnique({ where: { id: g.id } })).not.toBeNull();
  });

  it("desde la web: /api/guest/claim responde 409 y no deja la cookie de reclamar", async () => {
    const { POST: claim } = await import("@/app/api/guest/claim/route");
    const { g } = await guestWithMap();
    session.current = { user: { id: g.id } };
    const free = await claim();
    expect(free.status).toBe(200); expect(free.cookies.get(guest.CLAIM_COOKIE)?.value).toBeTruthy();
    await reqs.createDeletionRequest(prisma, { userId: g.id, via: "web" });
    const blocked = await claim();
    expect(blocked.status).toBe(409); expect((await blocked.json()).error.code).toBe("DELETION_PENDING");
    expect(blocked.cookies.get(guest.CLAIM_COOKIE)).toBeUndefined();
    session.current = null;
  });
});
