// /api/v1/me/deletion-request: la cuenta sale de la sesión y pedir no borra nada.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb } from "./setup";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
process.env.AUTH_SECRET = "test-secret-for-deletion-api-0123456789a";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let dt: typeof import("@/lib/device-tokens");
let route: typeof import("@/app/api/v1/me/deletion-request/route");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  dt = await import("@/lib/device-tokens");
  route = await import("@/app/api/v1/me/deletion-request/route");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
const user = () => prisma.user.create({ data: { discordId: String(BigInt("730000000000000000") + BigInt(++seq)), discordUsername: `u${seq}`, email: `u${seq}@x.test` } });
type Opt = { token?: string; body?: unknown; method?: string; headers?: Record<string, string> };
const req = (o: Opt = {}) => new Request("http://t/api/v1/me/deletion-request", {
  method: o.method ?? (o.body === undefined ? "GET" : "POST"),
  headers: { "content-type": "application/json", ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...o.headers },
  body: o.body === undefined ? undefined : JSON.stringify(o.body),
});
const web = { origin: "http://t", "x-forwarded-host": "t" }; // lo que manda el navegador desde el propio sitio
const rows = (userId: string) => prisma.accountDeletionRequest.findMany({ where: { userId }, orderBy: { requestedAt: "asc" } });
const guestUser = async () => {
  const g = await prisma.user.create({ data: { discordId: `guest_x${++seq}`, discordUsername: "Guest", email: `x${seq}@guest.invalid`, isGuest: true } });
  return { id: g.id, token: (await dt.createDeviceToken(g.id, "G")).token };
};
const guestPost = (token: string, ip: string) => route.POST(req({ token, body: { confirm: true }, headers: { "x-real-ip": ip } }));

describe("pedir el borrado", () => {
  it("Ana no puede pedir el de Bea: un campo de más → 400 y ninguna fila; sin campos de más, fila solo de Ana con su dispositivo", async () => {
    const ana = await user(); const bea = await user();
    const t = await dt.createDeviceToken(ana.id, "Pixel");
    for (const body of [{ confirm: true, userId: bea.id }, { confirm: true, email: "bea@x.test" }, {}, { confirm: false }, { confirm: "true" }, null]) {
      expect((await route.POST(req({ token: t.token, body }))).status).toBe(400);
    }
    expect(await rows(bea.id)).toHaveLength(0); expect(await rows(ana.id)).toHaveLength(0);
    const ok = await route.POST(req({ token: t.token, body: { confirm: true } }));
    expect(ok.status).toBe(201);
    const json = await ok.json();
    expect(Object.keys(json).sort()).toEqual(["deadline", "id", "requestedAt", "status"]); expect(json.status).toBe("pending");
    expect((await rows(ana.id))[0]).toMatchObject({ id: json.id, via: "app", deviceId: t.deviceId, isGuest: false, status: "PENDING" });
    expect(await rows(bea.id)).toHaveLength(0);
  });

  it("sin sesión, con Bearer inválido o revocado → 401 y ninguna fila; la cuenta fantasma y una sesión sin cuenta no pueden pedir", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A"); await dt.revokeDeviceToken(u.id, t.deviceId);
    session.current = { user: { id: u.id } }; // hay sesión web válida, pero un Bearer no válido no cae a ella
    for (const token of ["avt_" + "x".repeat(43), t.token]) {
      expect((await route.POST(req({ token, body: { confirm: true }, headers: web }))).status).toBe(401);
    }
    session.current = null;
    expect((await route.POST(req({ body: { confirm: true }, headers: web }))).status).toBe(401);
    expect(await rows(u.id)).toHaveLength(0);
    const { ensureGhost } = await import("@/lib/account-deletion/ghost");
    const ghost = await ensureGhost(prisma);
    for (const id of [ghost.id, "cnoexiste000000000000000000"]) {
      session.current = { user: { id } };
      expect((await route.POST(req({ body: { confirm: true }, headers: web }))).status).toBe(401);
      expect(await rows(id)).toHaveLength(0);
    }
    expect((await route.GET(req({ headers: web }))).status).toBe(401); // sesión de una cuenta que ya no existe
    session.current = null;
  });

  it("pedir dos veces, también en paralelo, deja una sola fila con el mismo requestedAt", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    const post = () => route.POST(req({ token: t.token, body: { confirm: true } }));
    const [a, b] = await Promise.all([post(), post()]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const c = await post(); expect(c.status).toBe(200);
    const bodies = await Promise.all([a, b, c].map((r) => r.json()));
    expect(new Set(bodies.map((x) => x.id)).size).toBe(1); expect(new Set(bodies.map((x) => x.requestedAt)).size).toBe(1);
    expect(await rows(u.id)).toHaveLength(1);
  });

  it("pedir no borra nada: usuario, dispositivos, mapas y rutas siguen igual", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "Pixel");
    const map = await prisma.clan.create({ data: { name: `mapa-${seq}`, kind: "PERSONAL", createdById: u.id } });
    await prisma.clanMember.create({ data: { userId: u.id, clanId: map.id, appRole: "ADMIN", roleSource: "personal:owner" } });
    await prisma.route.create({ data: { clanId: map.id, createdById: u.id, notes: "mi ruta" } });
    const snapshot = async () => JSON.stringify({
      user: await prisma.user.findUnique({ where: { id: u.id } }),
      tokens: await prisma.deviceToken.findMany({ where: { userId: u.id }, select: { id: true, revokedAt: true } }),
      maps: await prisma.clan.findMany({ where: { createdById: u.id } }),
      routes: await prisma.route.findMany({ where: { clanId: map.id } }),
      members: await prisma.clanMember.findMany({ where: { userId: u.id } }),
    });
    const before = await snapshot();
    expect((await route.POST(req({ token: t.token, body: { confirm: true } }))).status).toBe(201);
    expect(await snapshot()).toBe(before);
    expect(await dt.verifyDeviceToken(t.token)).not.toBeNull();
  });

  it("por sesión web, POST y DELETE con Origin ajeno, sin Origin o sin JSON → 403; desde el propio sitio pasan", async () => {
    const u = await user(); session.current = { user: { id: u.id } };
    const bad: Record<string, string>[] = [{ origin: "https://evil.example", "x-forwarded-host": "t" }, { "x-forwarded-host": "t" }, { ...web, "content-type": "text/plain" }];
    for (const headers of bad) {
      expect((await route.POST(req({ body: { confirm: true }, headers }))).status).toBe(403);
      expect((await route.DELETE(req({ method: "DELETE", headers }))).status).toBe(403);
    }
    expect(await rows(u.id)).toHaveLength(0);
    expect((await route.POST(req({ body: { confirm: true }, headers: web }))).status).toBe(201);
    expect((await rows(u.id))[0]).toMatchObject({ via: "web", deviceId: null });
    expect((await route.DELETE(req({ method: "DELETE", headers: web }))).status).toBe(204);
    session.current = null;
  });

  it("anular: solo la propia, desde cualquier dispositivo de la cuenta; después se puede volver a pedir", async () => {
    const ana = await user(); const bea = await user();
    const ta = await dt.createDeviceToken(ana.id, "A"); const tb = await dt.createDeviceToken(bea.id, "B");
    expect(await (await route.GET(req({ token: ta.token }))).json()).toEqual({ status: "none" });
    const first = await (await route.POST(req({ token: ta.token, body: { confirm: true } }))).json();
    expect(await (await route.GET(req({ token: ta.token }))).json()).toEqual(first);
    expect(await (await route.GET(req({ token: tb.token }))).json()).toEqual({ status: "none" }); // Bea no ve la de Ana
    expect((await route.DELETE(req({ token: tb.token, method: "DELETE" }))).status).toBe(404);     // ni la anula
    expect((await rows(ana.id))[0].status).toBe("PENDING");
    const ta2 = await dt.createDeviceToken(ana.id, "A2");
    const del = await route.DELETE(req({ token: ta2.token, method: "DELETE" }));
    expect(del.status).toBe(204); expect(await del.text()).toBe("");
    const [row] = await rows(ana.id);
    expect(row).toMatchObject({ status: "CANCELLED", pendingKey: null }); expect(row.closedAt).not.toBeNull();
    expect((await route.DELETE(req({ token: ta.token, method: "DELETE" }))).status).toBe(404);
    const again = await route.POST(req({ token: ta.token, body: { confirm: true } }));
    expect(again.status).toBe(201); expect((await again.json()).id).not.toBe(first.id);
    expect(await rows(ana.id)).toHaveLength(2);
  });

  it("más de 5 peticiones por hora y cuenta → 429", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await route.POST(req({ token: t.token, body: { confirm: true } }))).status);
    expect(statuses).toEqual([201, 200, 200, 200, 200, 429]);
  });

  it("una cuenta crea como mucho 3 solicitudes en 24 horas: pedir y anular en bucle se corta; las de hace más de un día no cuentan", async () => {
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    const post = () => route.POST(req({ token: t.token, body: { confirm: true } }));
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) {
      statuses.push((await post()).status);
      expect((await route.DELETE(req({ token: t.token, method: "DELETE" }))).status).toBe(204);
    }
    const blocked = await post(); statuses.push(blocked.status);
    expect(statuses).toEqual([201, 201, 201, 429]); expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
    expect(await rows(u.id)).toHaveLength(3);
    await prisma.accountDeletionRequest.updateMany({ where: { userId: u.id }, data: { requestedAt: new Date(Date.now() - 25 * 3600e3) } });
    expect((await post()).status).toBe(201); // quinta petición de la hora: todavía dentro del límite de 5
  });

  it("invitados: como mucho 3 solicitudes creadas por día desde la misma red (IPv6 por /64); repetir no gasta y a las cuentas de Discord no les afecta", async () => {
    const guest = async () => {
      const g = await prisma.user.create({ data: { discordId: `guest_r${++seq}`, discordUsername: "Guest", email: `r${seq}@guest.invalid`, isGuest: true } });
      return { id: g.id, token: (await dt.createDeviceToken(g.id, "G")).token };
    };
    const post = (token: string, ip: string) => route.POST(req({ token, body: { confirm: true }, headers: { "x-real-ip": ip } }));
    const [a, b, c, d, e] = [await guest(), await guest(), await guest(), await guest(), await guest()];
    expect((await post(a.token, "2a01:db8:1:2::1")).status).toBe(201);
    expect((await post(a.token, "2a01:db8:1:2::1")).status).toBe(200);                  // repetir no gasta
    expect((await post(b.token, "2a01:db8:1:2:aaaa::2")).status).toBe(201);             // otra dirección del mismo /64
    expect((await post(c.token, "2a01:db8:1:2:ffff:ffff:ffff:ffff")).status).toBe(201);
    const blocked = await post(d.token, "2a01:db8:1:2::4");
    expect(blocked.status).toBe(429); expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
    expect(await rows(d.id)).toHaveLength(0);
    expect((await post(a.token, "2a01:db8:1:2::1")).status).toBe(200);                  // quien ya la tenía pedida sigue viéndola
    expect((await post(e.token, "2a01:db8:1:3::1")).status).toBe(201);                  // otro /64
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    expect((await post(t.token, "2a01:db8:1:2::9")).status).toBe(201);                  // una cuenta de Discord no cuenta
    expect((await post(d.token, "203.0.113.7")).status).toBe(201);                      // desde otra red (IPv4), sí
  });

  // Revisión de seguridad del 1-dic: el tope por red se gastaba DESPUÉS de crear, y varias peticiones a la vez pasaban
  // todas la consulta. Ahora se gasta antes y se devuelve si no se crea nada.
  it("invitados: varias peticiones a la vez desde una red no se saltan el tope de 3", async () => {
    const gs = await Promise.all(Array.from({ length: 6 }, () => guestUser()));
    const res = await Promise.all(gs.map((g) => guestPost(g.token, "198.51.100.23")));
    expect(res.map((r) => r.status).sort()).toEqual([201, 201, 201, 429, 429, 429]);
  });

  // Decidido el 1-dic: como mucho 20 solicitudes de invitado al día entre todas las redes, contadas en la tabla.
  it("invitados, todos juntos: como mucho 20 al día; a las cuentas de Discord no les afecta y quien se queda fuera no gasta el tope de su red", async () => {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const already = await prisma.accountDeletionRequest.count({ where: { isGuest: true, requestedAt: { gt: since } } });
    const filler: string[] = [];
    for (let i = already; i < 20; i++) {
      const g = await guestUser();
      filler.push((await prisma.accountDeletionRequest.create({ data: { userId: g.id, pendingKey: g.id, isGuest: true, via: "web", deadline: new Date(Date.now() + 14 * 86_400_000) } })).id);
    }
    const out = [await guestUser(), await guestUser(), await guestUser()];
    for (const g of out) {
      const r = await guestPost(g.token, "198.51.100.77");
      expect(r.status).toBe(429); expect((await r.json()).error.code).toBe("RATE_LIMITED");
      expect(await rows(g.id)).toHaveLength(0);
    }
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    expect((await guestPost(t.token, "198.51.100.77")).status).toBe(201);
    await prisma.accountDeletionRequest.deleteMany({ where: { id: { in: filler } } });
    // Con sitio otra vez, esa red sigue teniendo sus 3: los tres de antes no gastaron nada.
    for (const g of out) expect((await guestPost(g.token, "198.51.100.77")).status).toBe(201);
  });

  // Revisión de seguridad del 1-dic: con la página abierta de antes del borrado, «Anular» daba 404 y la web decía
  // «Solicitud anulada. Tu cuenta sigue como estaba.». Con la cuenta borrada, anular es 401, como pedir y consultar.
  it("anular con una sesión cuya cuenta ya no existe → 401, no 404", async () => {
    const gone = await user(); await prisma.user.delete({ where: { id: gone.id } });
    session.current = { user: { id: gone.id } };
    try {
      expect((await route.DELETE(req({ method: "DELETE", headers: web }))).status).toBe(401);
    } finally { session.current = null; }
  });

  it("/api/v1/me da el usuario de Discord (null para un invitado)", async () => {
    const { GET: me } = await import("@/app/api/v1/me/route");
    const u = await user(); const t = await dt.createDeviceToken(u.id, "A");
    expect(await (await me(req({ token: t.token }))).json()).toEqual({ id: u.id, isGuest: false, name: u.discordUsername, discordUsername: u.discordUsername });
    const g = await prisma.user.create({ data: { discordId: `guest_m${++seq}`, discordUsername: "Guest", email: `g${seq}@guest.invalid`, isGuest: true } });
    const tg = await dt.createDeviceToken(g.id, "G");
    expect(await (await me(req({ token: tg.token }))).json()).toEqual({ id: g.id, isGuest: true, name: null, discordUsername: null });
  });
});
