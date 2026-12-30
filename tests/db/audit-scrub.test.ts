// El historial no guarda más de lo que hace falta: ni secretos, ni notas de lo que ya no existe.
import { it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { runBackgroundJobs } from "./background-jobs";

vi.mock("@/lib/vigil-bot-client", () => ({
  fetchUserRoleFromBot: vi.fn(), fetchGuildHealth: vi.fn(), fetchUserGuildPermissions: vi.fn(),
  GuildOrMemberNotFoundError: class extends Error {}, BotUnavailableError: class extends Error {},
}));
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));

const HOOK = "https://discord.com/api/webhooks/123456789012345678/abcDEF_ghi-jkl";
let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
beforeAll(async () => { db = await startTestDb(); prisma = (await import("@/lib/prisma")).prisma; }, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
async function mapWithRoute(deletedDaysAgo?: number) {
  seq++;
  const u = await prisma.user.create({ data: { discordId: `20000000000000000${seq}`, discordUsername: `u${seq}`, email: `u${seq}@x.test`, displayName: `Nombre ${seq}` } });
  const clan = await prisma.clan.create({ data: { name: `map-${seq}`, kind: "PERSONAL", createdById: u.id } });
  await prisma.clanMember.create({ data: { userId: u.id, clanId: clan.id, appRole: "ADMIN", roleSource: "personal:owner" } });
  const [a, b] = await Promise.all(["Casitos-Atinaum", "Hiles-Izizaum"].map((name) => prisma.zone.upsert({ where: { name }, create: { name, type: "AVALON", tier: 6 }, update: {} })));
  const deletedAt = deletedDaysAgo ? new Date(Date.now() - deletedDaysAgo * 864e5) : null;
  const route = await prisma.route.create({ data: { clanId: clan.id, createdById: u.id, notes: "nota", deletedAt, hops: { create: [
    { order: 0, fromZoneId: a.id, toZoneId: b.id, portalSize: 7, expiresAt: new Date(Date.now() + 3600e3), statusNote: "gankers", statusSetById: u.id, deletedAt },
  ] } }, include: { hops: true } });
  const line = (action: string, targetId: string | null, details: object) => prisma.auditLog.create({ data: { clanId: clan.id, userId: u.id, action, targetId, details } });
  const note = await line("ROUTE_UPDATE", route.id, { via: "sync", notes: "nota" });
  const hopNote = await line("HOP_STATUS_CHANGED", String(route.hops[0].id), { status: "WATCHED", statusNote: "gankers" });
  session.current = { user: { id: u.id } };
  return { u, clan, route, line, details: async (id: number) => (await prisma.auditLog.findUniqueOrThrow({ where: { id } })).details, note, hopNote };
}

it("al eliminarse del todo una ruta, sus notas salen del historial; quién hizo qué se queda", async () => {
  const gone = await mapWithRoute(8); const alive = await mapWithRoute(); const inTrash = await mapWithRoute(6);
  await runBackgroundJobs();
  expect(await gone.details(gone.note.id)).toEqual({ via: "sync" });
  expect(await gone.details(gone.hopNote.id)).toEqual({ status: "WATCHED" });
  for (const m of [alive, inTrash]) {
    expect(await m.details(m.note.id)).toEqual({ via: "sync", notes: "nota" });
    expect(await m.details(m.hopNote.id)).toEqual({ status: "WATCHED", statusNote: "gankers" });
  }
});

it("la dirección del webhook no se apunta, y la que quedó apuntada se quita", async () => {
  const { PATCH } = await import("@/app/api/clans/[clanId]/route");
  const m = await mapWithRoute();
  const patch = (body: object) => PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ clanId: m.clan.id }) });
  expect((await patch({ discordWebhookUrl: HOOK })).status).toBe(200);
  expect((await patch({ discordWebhookUrl: null, name: "Otro nombre" })).status).toBe(200);
  const lines = await prisma.auditLog.findMany({ where: { clanId: m.clan.id, action: "SETTINGS_CHANGE" }, orderBy: { id: "asc" } });
  expect(lines.map((l) => l.details)).toEqual([{ discordWebhookUrl: "changed" }, { discordWebhookUrl: null, name: "Otro nombre" }]);
  const old = await m.line("SETTINGS_CHANGE", null, { discordWebhookUrl: HOOK.replace("https", "HTTPS"), name: "x" });
  const off = await m.line("SETTINGS_CHANGE", null, { discordWebhookUrl: null });
  await runBackgroundJobs();
  expect(await m.details(old.id)).toEqual({ discordWebhookUrl: "changed", name: "x" });
  expect(await m.details(off.id)).toEqual({ discordWebhookUrl: null });
});

it("un enlace de ver no lleva identificadores internos de nadie", async () => {
  const { loadActiveRoutes } = await import("@/lib/map-routes");
  const m = await mapWithRoute();
  const { routes } = await loadActiveRoutes(m.clan.id);
  expect(routes).toHaveLength(1);
  expect(routes[0]).toMatchObject({ id: m.route.id, notes: "nota", createdBy: { id: "", displayName: m.u.displayName }, hops: [{ portalSize: 7, statusNote: "gankers", fromZone: { name: "Casitos-Atinaum" } }] });
  expect(JSON.stringify(routes)).not.toContain(m.u.id);
  expect(JSON.stringify(routes)).not.toContain(m.clan.id);
});

it("desde la app también consta quién borró y quién restauró una ruta", async () => {
  const { applyChanges } = await import("@/lib/sync");
  const m = await mapWithRoute();
  const push = async (deletedAt: string | null) => {
    const base = (await prisma.route.findUniqueOrThrow({ where: { id: m.route.id } })).updatedAt.toISOString();
    return applyChanges(m.clan.id, m.u.id, { routes: [{ id: m.route.id, deletedAt, baseUpdatedAt: base }], hops: [] } as never, "ADMIN");
  };
  expect((await push(new Date().toISOString())).applied).toHaveLength(1);
  expect((await push(null)).applied).toHaveLength(1);
  const lines = await prisma.auditLog.findMany({ where: { clanId: m.clan.id, id: { gt: m.hopNote.id } }, orderBy: { id: "asc" } });
  expect(lines.map((l) => [l.action, l.details])).toEqual([["ROUTE_DELETE", { via: "sync" }], ["ROUTE_HOPS_RESTORE", { via: "sync" }]]);
});
