// El rol en un clan de Discord sale de los roles de la persona en el servidor y de los mapeos del clan.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";
import { discordUser, snowflake } from "./deletion-fixtures";

const session = { current: null as null | { user: { id: string } } };
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
// Lo que se deja para después de responder (`after`) se ejecuta aquí a mano.
const background = vi.hoisted(() => { const jobs: (() => unknown)[] = []; return { jobs, run: async () => { for (const j of jobs.splice(0)) await j(); } }; });
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (job: () => unknown) => { background.jobs.push(job); } }));
const nextAuth = vi.hoisted(() => ({ config: null as null | { callbacks: { jwt: (a: unknown) => Promise<unknown> } } }));
vi.mock("next-auth", () => ({ default: (config: never) => { nextAuth.config = config; return {}; } }));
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
  it("sin rol mapeado no hay acceso, responda o no el bot", async () => {
    const { x, clan, mapping } = await clanWithMember();
    // Con el bot caído cuentan sus últimos roles conocidos y los mapeos de ahora.
    bot.reply = () => { throw new Error("caído"); }; perms.invalidateRoleCache(x.id, clan.id);
    await prisma.clanRoleMapping.update({ where: { id: mapping.id }, data: { appRole: "VIEWER" } });
    expect(await perms.requireRole(x.id, clan.id, "VIEWER", "GET")).toEqual({ role: "VIEWER", stale: true });
    await prisma.clanRoleMapping.delete({ where: { id: mapping.id } });
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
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

  it("al cambiar los mapeos, los listados enseñan el rol nuevo sin esperar a que cada cual entre", async () => {
    const { lead, x, clan, member, mapping } = await clanWithMember(); const other = snowflake();
    const y = await discordUser(prisma, "y"); await prisma.clanMember.create({ data: { userId: y.id, clanId: clan.id } }); // entró antes de que su rol valiera
    const guest = await discordUser(prisma, "z"); await prisma.clanMember.create({ data: { userId: guest.id, clanId: clan.id, appRole: "VIEWER", roleSource: "share:abc" } });
    await prisma.clanMember.create({ data: { userId: lead.id, clanId: clan.id, appRole: "ADMIN", roleSource: "creator:permanent" } });
    session.current = { user: { id: lead.id } };
    const list = await import("@/app/api/clans/[clanId]/role-mappings/route"); const one = await import("@/app/api/clans/[clanId]/role-mappings/[id]/route");
    const map = async (discordRoleId: string, appRole: string) => {
      const res = await list.POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ discordRoleId, discordRoleName: "r", appRole }) }), { params: Promise.resolve({ clanId: clan.id }) });
      expect(res.status).toBe(201); await background.run();
    };
    // Con el bot caído se rebaja igual: se conocen sus roles de Discord.
    bot.reply = () => { throw new Error("caído"); };
    await map(member, "VIEWER");
    expect((await stored(x.id, clan.id)).appRole).toBe("VIEWER"); expect((await stored(y.id, clan.id)).appRole).toBeNull();
    // Un mapeo nuevo da acceso a quien ya tenía ese rol.
    bot.reply = roles(other);
    await map(other, "EDITOR");
    expect(await stored(y.id, clan.id)).toMatchObject({ appRole: "EDITOR", roleSource: `discord:${other}` });
    expect((await stored(x.id, clan.id)).appRole).toBe("VIEWER");
    // Quitar el mapeo quita el rol a los suyos y a nadie más.
    expect((await one.DELETE(new Request("http://t/x", { method: "DELETE" }), { params: Promise.resolve({ clanId: clan.id, id: String(mapping.id) }) })).status).toBe(204);
    expect(await stored(x.id, clan.id)).toMatchObject({ appRole: null, roleSource: null });
    expect((await stored(y.id, clan.id)).appRole).toBe("EDITOR"); expect((await stored(guest.id, clan.id)).appRole).toBe("VIEWER"); expect((await stored(lead.id, clan.id)).appRole).toBe("ADMIN");
  });

  it("quien sale del servidor se queda sin rol; si el que falta es el bot, el rol se conserva", async () => {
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

  it("un 404 que no viene del bot es una caída: vale el último rol y no se guarda como «bot ausente»", async () => {
    const { x, clan } = await clanWithMember();
    bot.reply = () => new Response("404 page not found", { status: 404 }); perms.invalidateRoleCache(x.id, clan.id);
    expect(await perms.requireRole(x.id, clan.id, "EDITOR", "WRITE")).toEqual({ role: "EDITOR", stale: true });
  });

  it("quien salió del servidor no recupera el rol si el bot cae", async () => {
    const { x, clan } = await clanWithMember();
    await prisma.clanMember.updateMany({ where: { userId: x.id, clanId: clan.id }, data: { appRole: null } }); // como el webhook de salida
    bot.reply = () => { throw new Error("caído"); }; perms.invalidateRoleCache(x.id, clan.id);
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("al entrar con Discord el rol sale de los mapeos del clan", async () => {
    const { x, clan, member } = await clanWithMember();
    await vi.importActual("@/lib/auth");
    const login = async (ids: string[], computedAppRole: string | null) => {
      bot.reply = () => Response.json([{ guildId: clan.discordGuildId, discordRoleIds: ids, computedAppRole }]);
      await nextAuth.config!.callbacks.jwt({ token: { id: x.id, discordId: x.discordId }, trigger: "signIn" });
      return stored(x.id, clan.id);
    };
    expect(await login([member], null)).toMatchObject({ appRole: "EDITOR", roleSource: `discord:${member}` });
    expect(await login([snowflake()], "ADMIN")).toMatchObject({ appRole: null, roleSource: null });
  });
});
