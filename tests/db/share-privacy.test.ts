// Quien entra a un mapa personal por un enlace no ve la cuenta de Discord de los demás: solo el nombre visible que cada uno eligió.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";

const bot = vi.hoisted(() => ({ fetchUserRoleFromBot: vi.fn(), fetchGuildHealth: vi.fn(), fetchUserGuildPermissions: vi.fn() }));
vi.mock("@/lib/vigil-bot-client", () => ({ ...bot, GuildOrMemberNotFoundError: class extends Error {}, BotUnavailableError: class extends Error {} }));
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-share-privacy-0123456789";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let shares: typeof import("@/lib/map-shares");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  shares = await import("@/lib/map-shares");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
const user = (over: Record<string, unknown> = {}) => prisma.user.create({ data: { discordId: String(BigInt("300000000000000000") + BigInt(++seq)), discordUsername: `secreto${seq}`, globalNickname: `Apodo${seq}`, discordAvatar: `hash${seq}`, email: `s${seq}@x.test`, ...over } });
const params = (clanId: string) => ({ params: Promise.resolve({ clanId }) });
async function get(path: "members" | "routes" | "trash", clanId: string, as: string) {
  session.current = { user: { id: as } };
  const mod = path === "members" ? await import("@/app/api/clans/[clanId]/members/route") : path === "routes" ? await import("@/app/api/clans/[clanId]/routes/route") : await import("@/app/api/clans/[clanId]/trash/route");
  const r = await mod.GET(new Request(`http://t/api/clans/${clanId}/${path}`), params(clanId));
  expect(r.status).toBe(200);
  return r.text();
}
async function sharedMap() {
  const owner = await user(); const named = await user({ displayName: "Nombre elegido" }); const guest = await user();
  const map = await prisma.clan.create({ data: { name: `priv-${++seq}`, kind: "PERSONAL", createdById: owner.id } });
  await prisma.clanMember.create({ data: { userId: owner.id, clanId: map.id, appRole: "ADMIN", roleSource: "personal:owner" } });
  const s = await shares.createShare(map.id, "EDITOR", owner.id);
  await shares.joinByShare(s.token, named.id); await shares.joinByShare(s.token, guest.id);
  const zones = await Promise.all([1, 2].map((n) => prisma.zone.create({ data: { name: `Zona${++seq}-${n}`, type: "AVALON", tier: 6 } as never })));
  const later = new Date(Date.now() + 3600_000);
  await prisma.route.create({ data: { clanId: map.id, createdById: owner.id, hops: { create: { order: 0, fromZoneId: zones[0].id, toZoneId: zones[1].id, portalSize: 7, expiresAt: later } } } as never });
  await prisma.route.create({ data: { clanId: map.id, createdById: owner.id, hops: { create: { order: 0, fromZoneId: zones[0].id, toZoneId: zones[1].id, portalSize: 7, expiresAt: later, deletedAt: new Date() } } } as never });
  return { owner, named, guest, map };
}

describe("mapa personal compartido por enlace", () => {
  it("miembros, rutas y papelera: quien entró por el enlace no recibe usuario, apodo, avatar ni número de Discord de otros", async () => {
    const { owner, named, guest, map } = await sharedMap();
    for (const path of ["members", "routes", "trash"] as const) {
      const body = await get(path, map.id, guest.id);
      for (const secret of [owner.discordUsername, owner.globalNickname!, owner.discordAvatar!, owner.discordId, named.discordUsername, named.globalNickname!, named.discordAvatar!, named.discordId]) {
        expect(body, `${path}: ${secret}`).not.toContain(secret);
      }
    }
    expect(await get("members", map.id, guest.id)).toContain("Nombre elegido");
  });

  it("uno mismo sí se ve entero, y el dueño ve quién ha entrado en su mapa", async () => {
    const { owner, guest, map } = await sharedMap();
    expect(await get("members", map.id, guest.id)).toContain(guest.discordUsername);
    const asOwner = await get("members", map.id, owner.id);
    expect(asOwner).toContain(guest.discordUsername); expect(asOwner).toContain(guest.discordAvatar!);
  });

  it("abrir el enlace no entrega el nombre de nadie, tampoco el visible", async () => {
    const { named, map } = await sharedMap();
    await prisma.route.updateMany({ where: { clanId: map.id }, data: { createdById: named.id } });
    const { loadActiveRoutes } = await import("@/lib/map-routes");
    const { routes } = await loadActiveRoutes(map.id);
    expect(routes.length).toBeGreaterThan(0); expect(JSON.stringify(routes)).not.toContain("Nombre elegido");
  });

  it("enviar a Discord: en un mapa personal solo va el nombre visible, y sin él no va ninguno", async () => {
    const { owner, guest, map } = await sharedMap();
    await prisma.clan.update({ where: { id: map.id }, data: { discordWebhookUrl: "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_abcd" } });
    const route = await prisma.route.findFirstOrThrow({ where: { clanId: map.id, hops: { some: { deletedAt: null } } } });
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: unknown, init?: { body?: unknown }) => { sent.push(String(init?.body)); return new Response(null, { status: 204 }); }));
    try {
      const { POST } = await import("@/app/api/clans/[clanId]/routes/[routeId]/discord-push/route");
      const push = async () => {
        session.current = { user: { id: guest.id } };
        const r = await POST(new Request("http://t/x", { method: "POST" }), { params: Promise.resolve({ clanId: map.id, routeId: route.id }) });
        expect(r.ok, await r.clone().text()).toBe(true);
        return sent.splice(0).join("\n");
      };
      const plain = await push();
      expect(plain).toContain("Puerta 1"); expect(plain).not.toContain(owner.discordUsername); expect(plain).not.toContain(owner.globalNickname!); expect(plain).not.toContain("Registrado por");
      await prisma.user.update({ where: { id: owner.id }, data: { displayName: "Capitana" } });
      expect(await push()).toContain("Capitana");
    } finally { vi.unstubAllGlobals(); }
  });

  it("un clan de Discord no cambia: los miembros se ven como siempre", async () => {
    const owner = await user(); const member = await user();
    const clan = await prisma.clan.create({ data: { name: `dc-${++seq}`, kind: "DISCORD", discordGuildId: String(BigInt("400000000000000000") + BigInt(seq)), discordGuildName: "G", createdById: owner.id } });
    await prisma.clanRoleMapping.create({ data: { clanId: clan.id, discordRoleId: "r1", discordRoleName: "R", appRole: "VIEWER" } as never });
    await prisma.clanMember.create({ data: { userId: owner.id, clanId: clan.id, appRole: "ADMIN", roleSource: "creator:permanent" } });
    bot.fetchUserRoleFromBot.mockResolvedValue({ computedAppRole: "VIEWER", discordRoleIds: ["r1"] });
    expect(await get("members", clan.id, member.id)).toContain(owner.discordUsername);
  });

  it("un mapa nuevo no lleva el nombre de quien lo crea", async () => {
    const { createPersonalMap } = await import("@/lib/personal-maps");
    const u = await user({ displayName: "Visible" });
    const m = await createPersonalMap(u.id);
    expect("name" in m && m.name).toMatch(/^My map · [0-9a-f]{6}$/);
  });
});
