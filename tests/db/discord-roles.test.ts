// El rol en un clan de Discord sale de los roles que la persona tiene HOY y de los mapeos de HOY.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, snowflake } from "./deletion-fixtures";

const session = { current: null as null | { user: { id: string } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-discord-roles-0123456789a";
process.env.VIGIL_BOT_API_URL = "http://bot.test"; process.env.VIGIL_BOT_SHARED_SECRET = "secreto-de-prueba";

// El bot, por HTTP y con sus respuestas reales: 200 con los roles, o 404 con el motivo en error.message.
const bot = { reply: () => new Response("{}") as Response | Promise<Response> };
const roles = (...ids: string[]) => () => Response.json({ discordRoleIds: ids, computedAppRole: null });
const notFound = (message: string) => () => Response.json({ error: { code: "NOT_FOUND", message } }, { status: 404 });

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let perms: typeof import("@/lib/permissions");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  perms = await import("@/lib/permissions");
  vi.stubGlobal("fetch", vi.fn(async () => bot.reply()));
}, 120_000);
afterAll(async () => { vi.unstubAllGlobals(); await prisma?.$disconnect(); await db?.stop(); });

async function clanWithMember() {
  const lead = await discordUser(prisma, "lead"); const x = await discordUser(prisma, "x"); const member = snowflake();
  const clan = await prisma.clan.create({ data: { name: `clan-${snowflake()}`, kind: "DISCORD", discordGuildId: snowflake(), createdById: lead.id } });
  const mapping = await prisma.clanRoleMapping.create({ data: { clanId: clan.id, discordRoleId: member, discordRoleName: "Miembro", appRole: "EDITOR" } });
  bot.reply = roles(member);
  expect((await perms.requireRole(x.id, clan.id, "EDITOR", "WRITE")).role).toBe("EDITOR");
  return { lead, x, clan, member, mapping };
}
const stored = (userId: string, clanId: string) => prisma.clanMember.findUniqueOrThrow({ where: { userId_clanId: { userId, clanId } } });

describe("rol en un clan de Discord", () => {
  it("al perder el rol en Discord pierde el acceso, también con el bot caído después", async () => {
    const { x, clan } = await clanWithMember();
    bot.reply = roles(); perms.invalidateRoleCache(x.id, clan.id);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
    expect(await stored(x.id, clan.id)).toMatchObject({ appRole: null, roleSource: null });
    bot.reply = () => { throw new Error("caído"); }; perms.invalidateRoleCache(x.id, clan.id);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("borrar o rebajar el mapeo se nota en la siguiente petición", async () => {
    const { lead, x, clan, member, mapping } = await clanWithMember();
    session.current = { user: { id: lead.id } };
    const list = await import("@/app/api/clans/[clanId]/role-mappings/route");
    const down = new Request("http://t/x", { method: "POST", body: JSON.stringify({ discordRoleId: member, discordRoleName: "Miembro", appRole: "VIEWER" }) });
    expect((await list.POST(down, { params: Promise.resolve({ clanId: clan.id }) })).status).toBe(201);
    expect((await perms.requireRole(x.id, clan.id, "VIEWER", "GET")).role).toBe("VIEWER");
    const one = await import("@/app/api/clans/[clanId]/role-mappings/[id]/route");
    expect((await one.DELETE(new Request("http://t/x", { method: "DELETE" }), { params: Promise.resolve({ clanId: clan.id, id: String(mapping.id) }) })).status).toBe(204);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("quien ya no está en el servidor pierde el rol guardado; si el que falta es el bot, no se toca", async () => {
    const { x, clan } = await clanWithMember();
    bot.reply = notFound("guild-not-found"); perms.invalidateRoleCache(x.id, clan.id);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "BOT_NOT_IN_GUILD" });
    expect((await stored(x.id, clan.id)).appRole).toBe("EDITOR");
    bot.reply = notFound("member-not-found"); perms.invalidateRoleCache(x.id, clan.id);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
    expect((await stored(x.id, clan.id)).appRole).toBeNull();
  });

  it("quien creó el clan sigue siendo ADMIN sin rol mapeado y aunque salga del servidor; con el bot caído vale el último rol", async () => {
    const { lead, x, clan } = await clanWithMember();
    for (const r of [roles(), notFound("member-not-found")]) {
      bot.reply = r; perms.invalidateRoleCache(lead.id, clan.id);
      expect((await perms.requireRole(lead.id, clan.id, "ADMIN", "WRITE")).role).toBe("ADMIN");
    }
    bot.reply = () => new Response("", { status: 502 }); perms.invalidateRoleCache(x.id, clan.id);
    expect(await perms.requireRole(x.id, clan.id, "EDITOR", "WRITE")).toEqual({ role: "EDITOR", stale: true });
  });
});
