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
    expect(await stored(x.id, clan.id)).toMatchObject({ appRole: null, roleSource: `unmapped:${member}` });
    expect((await stored(y.id, clan.id)).appRole).toBe("EDITOR"); expect((await stored(guest.id, clan.id)).appRole).toBe("VIEWER"); expect((await stored(lead.id, clan.id)).appRole).toBe("ADMIN");
  });

  it("si se quita un mapeo mientras el bot contesta, la respuesta tardía no devuelve el rol", async () => {
    const { lead, clan, member, mapping } = await clanWithMember();
    const y = await discordUser(prisma, "y"); await prisma.clanMember.create({ data: { userId: y.id, clanId: clan.id } });
    let answer!: (r: Response) => void; let asked!: () => void; const waiting = new Promise<void>((r) => { asked = r; });
    bot.reply = () => { asked(); return new Promise<Response>((r) => { answer = r; }); };
    const late = perms.refreshMembersWithoutRole(clan.id); await waiting;
    session.current = { user: { id: lead.id } };
    const asking = answer; bot.reply = roles();
    const one = await import("@/app/api/clans/[clanId]/role-mappings/[id]/route");
    expect((await one.DELETE(new Request("http://t/x", { method: "DELETE" }), { params: Promise.resolve({ clanId: clan.id, id: String(mapping.id) }) })).status).toBe(204);
    asking(Response.json({ discordRoleIds: [member], computedAppRole: null })); await late;
    expect((await stored(y.id, clan.id)).appRole).toBeNull();
    await expect(perms.requireRole(y.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
  });

  it("quitar un mapeo y volver a ponerlo devuelve el rol a todo el mundo, también con el bot caído o con muchos miembros", async () => {
    const { lead, x, clan, member, mapping } = await clanWithMember();
    session.current = { user: { id: lead.id } };
    const list = await import("@/app/api/clans/[clanId]/role-mappings/route"); const one = await import("@/app/api/clans/[clanId]/role-mappings/[id]/route");
    const add = async (appRole: string) => {
      const res = await list.POST(new Request("http://t/x", { method: "POST", body: JSON.stringify({ discordRoleId: member, discordRoleName: "r", appRole }) }), { params: Promise.resolve({ clanId: clan.id }) });
      expect(res.status).toBe(201); await background.run(); return (await res.json()) as { id: number };
    };
    const remove = async (id: number) => expect((await one.DELETE(new Request("http://t/x", { method: "DELETE" }), { params: Promise.resolve({ clanId: clan.id, id: String(id) }) })).status).toBe(204);
    // Con el bot caído: se conocen sus roles de Discord.
    await remove(mapping.id); expect((await stored(x.id, clan.id)).appRole).toBeNull();
    bot.reply = () => { throw new Error("caído"); };
    await expect(perms.requireRole(x.id, clan.id, "VIEWER", "GET")).rejects.toMatchObject({ code: "NOT_MEMBER" });
    await add("VIEWER"); expect((await stored(x.id, clan.id)).appRole).toBe("VIEWER");
    // Más de 500 personas sin rol guardado, y un fallo suelto del bot por el camino.
    const ids = Array.from({ length: 501 }, () => snowflake());
    await prisma.user.createMany({ data: ids.map((d) => ({ discordId: d, discordUsername: `m${d}`, displayName: d, email: `${d}@discord.local` })) });
    const people = await prisma.user.findMany({ where: { discordId: { in: ids } }, select: { id: true } });
    await prisma.clanMember.createMany({ data: people.map((p) => ({ userId: p.id, clanId: clan.id })) });
    let calls = 0; bot.reply = () => (++calls === 3 ? new Response("", { status: 502 }) : roles(member)());
    await add("EDITOR");
    expect(await prisma.clanMember.count({ where: { clanId: clan.id, appRole: null } })).toBe(0);
  }, 60_000);

  it("quien sale del servidor no recupera el rol: ni con una respuesta tardía del bot ni si el mapeo se quita y vuelve", async () => {
    const { x, clan, member, mapping } = await clanWithMember();
    let answer!: (r: Response) => void; let asked!: () => void; const waiting = new Promise<void>((r) => { asked = r; });
    bot.reply = () => { asked(); return new Promise<Response>((r) => { answer = r; }); };
    perms.invalidateRoleCache(x.id, clan.id); await new Promise((r) => setTimeout(r, 5));
    const late = perms.getUserRoleInClan(x.id, clan.id); await waiting; await new Promise((r) => setTimeout(r, 5));
    const { createHmac } = await import("node:crypto"); const { POST } = await import("@/app/api/webhooks/vigil/member-leave/route");
    const body = JSON.stringify({ guildId: clan.discordGuildId, discordId: x.discordId, timestamp: new Date().toISOString() });
    const res = await POST(new Request("http://t/x", { method: "POST", body, headers: { "x-vigil-signature": createHmac("sha256", process.env.VIGIL_BOT_SHARED_SECRET!).update(body).digest("hex") } }));
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    answer(Response.json({ discordRoleIds: [member], computedAppRole: null }));
    expect((await late).appRole).toBeNull(); expect(await stored(x.id, clan.id)).toMatchObject({ appRole: null, roleSource: null });
    await prisma.clanRoleMapping.delete({ where: { id: mapping.id } }); await perms.applyRoleMappings(clan.id);
    await prisma.clanRoleMapping.create({ data: { clanId: clan.id, discordRoleId: member, discordRoleName: "Miembro", appRole: "EDITOR" } }); await perms.applyRoleMappings(clan.id);
    expect((await stored(x.id, clan.id)).appRole).toBeNull();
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

  it("quien creó el clan sigue siendo ADMIN cuando llega el aviso de que ha salido del servidor", async () => {
    const { lead, clan } = await clanWithMember();
    bot.reply = roles(); expect((await perms.requireRole(lead.id, clan.id, "ADMIN", "WRITE")).role).toBe("ADMIN");
    const { createHmac } = await import("node:crypto"); const { POST } = await import("@/app/api/webhooks/vigil/member-leave/route");
    const body = JSON.stringify({ guildId: clan.discordGuildId, discordId: lead.discordId, timestamp: new Date().toISOString() });
    expect((await POST(new Request("http://t/x", { method: "POST", body, headers: { "x-vigil-signature": createHmac("sha256", process.env.VIGIL_BOT_SHARED_SECRET!).update(body).digest("hex") } }))).status).toBe(200);
    bot.reply = notFound("member-not-found");
    expect((await perms.requireRole(lead.id, clan.id, "ADMIN", "WRITE")).role).toBe("ADMIN");
    expect(await stored(lead.id, clan.id)).toMatchObject({ appRole: "ADMIN", roleSource: "creator:permanent" }); // sigue en sus listados
  });

  it("cambiar el rol de una asignación que otra persona acaba de quitar no la vuelve a crear", async () => {
    const { lead, x, clan, mapping } = await clanWithMember(); session.current = { user: { id: lead.id } };
    const one = await import("@/app/api/clans/[clanId]/role-mappings/[id]/route"); const at = { params: Promise.resolve({ clanId: clan.id, id: String(mapping.id) }) };
    const change = (appRole: string) => one.PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify({ appRole }) }), at);
    expect((await change("VIEWER")).status).toBe(200); expect((await stored(x.id, clan.id)).appRole).toBe("VIEWER");
    expect((await change("JEFE")).status).toBe(400);
    expect((await one.DELETE(new Request("http://t/x", { method: "DELETE" }), at)).status).toBe(204);
    expect((await change("EDITOR")).status).toBe(404);
    expect(await prisma.clanRoleMapping.count({ where: { clanId: clan.id } })).toBe(0); expect((await stored(x.id, clan.id)).appRole).toBeNull();
    // Ni la de otro clan.
    const other = await clanWithMember(); session.current = { user: { id: lead.id } };
    expect((await one.PATCH(new Request("http://t/x", { method: "PATCH", body: JSON.stringify({ appRole: "ADMIN" }) }), { params: Promise.resolve({ clanId: clan.id, id: String(other.mapping.id) }) })).status).toBe(404);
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
