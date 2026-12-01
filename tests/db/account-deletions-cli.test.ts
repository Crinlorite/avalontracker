// scripts/account-deletions.ts: la orden con la que se revisan y ejecutan las solicitudes de borrado.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb } from "./setup";
import { scenario, discordUser } from "./deletion-fixtures";

process.env.AUTH_SECRET = "test-secret-for-deletions-cli-0123456789a";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let guest: typeof import("@/lib/guest");
let reqs: typeof import("@/lib/account-deletion/requests");
let cli: typeof import("../../scripts/account-deletions");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  guest = await import("@/lib/guest");
  reqs = await import("@/lib/account-deletion/requests");
  cli = await import("../../scripts/account-deletions");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

async function run(...argv: string[]) {
  const out: string[] = []; const err: string[] = [];
  const code = await cli.main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, prisma);
  return { code, out: out.join("\n"), err: err.join("\n") };
}
async function runIn(input: string, ...argv: string[]) { // lo mismo, con lo que llega por la entrada estándar
  const out: string[] = []; const err: string[] = [];
  const code = await cli.main(argv, { out: (l) => out.push(l), err: (l) => err.push(l), readStdin: async () => input }, prisma);
  return { code, out: out.join("\n"), err: err.join("\n") };
}
const pending = async (userId: string, via: "app" | "web" = "app") => (await reqs.createDeletionRequest(prisma, { userId, via })).request;
const rowOf = (id: string) => prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id } });
type Listed = { id: string; userId: string; isGuest: boolean; via: string };

describe("account-deletions", () => {
  it("run sin --confirm, con otro id o con un id mal formado no hace nada", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    for (const argv of [["run", r.id], ["run", r.id, "--confirm", "cotro00000000000000000000"], ["run", "x; rm -rf /", "--confirm", "x; rm -rf /"], ["run"], ["show", "../../etc/passwd"], ["borra-todo"], []]) {
      expect((await run(...argv)).code).toBe(2);
    }
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
    expect((await rowOf(r.id)).status).toBe("PENDING");
  });

  it("show simula sin tocar nada: de quién es, recuentos, clan sin ADMIN permanente y si hay correo real", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    const { code, out } = await run("show", r.id);
    expect(code).toBe(0);
    // De quién es, sin datos de la persona (decidido el 1-dic: no llegan a la sesión que la ejecuta).
    expect(out).toContain("cuenta de Discord"); expect(out).not.toContain(s.ana.discordUsername);
    expect(out).toContain("correo real: sí"); expect(out).toContain("a la papelera: 2"); expect(out).toContain(s.guild.id);
    expect(out).toContain(`run ${r.id} --confirm ${r.id}`);
    for (const secret of ["ana visible", s.guild.name, "ruta de Ana", "cuidado con el gank", s.ana.email]) expect(out).not.toContain(secret);
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
    expect((await prisma.route.findUniqueOrThrow({ where: { id: s.bNoted.id } })).notes).toBe("cuidado con el gank");
    expect((await rowOf(r.id)).status).toBe("PENDING");
    const nomail = await discordUser(prisma, "sincorreo"); const r2 = await pending(nomail.id);
    expect((await run("show", r2.id)).out).toContain("correo real: no");
    const g = await guest.createGuestUser(); const r3 = await pending(g.id, "web");
    const shownGuest = (await run("show", r3.id)).out;
    expect(shownGuest).toContain("invitado"); expect(shownGuest).not.toContain("@");
  });

  it("run --confirm borra, cierra como DONE y lo cuenta con números, diciendo de quién era", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    const { code, out } = await run("run", r.id, "--confirm", r.id);
    expect(code).toBe(0); expect(out).toContain("DONE"); expect(out).toContain("a la papelera: 2");
    // Lo que ve la sesión (antes de la marca): de quién era sin datos de la persona. Lo de después, el lanzador lo
    // guarda en un fichero que solo lee root (decidido el 1-dic).
    const [visible, mail] = out.split("@@CORREO@@\n");
    expect(visible).toContain("era de: cuenta de Discord");
    for (const secret of ["ana visible", s.guild.name, "ruta de Ana", s.ana.email, s.ana.discordUsername]) expect(visible).not.toContain(secret);
    // «Hecho» solo lo dice el servidor: la plantilla de «cuenta borrada» sale de run, al cerrar como DONE, con su fecha.
    expect(mail).toContain(`Para: ${s.ana.email}`);
    expect(mail).toContain("Tu cuenta de Avalon Tracker se borró el"); expect(mail).toContain("Your Avalon Tracker account was deleted on");
    const closedAt = (await rowOf(r.id)).closedAt!;
    const madrid = (f: string) => new Intl.DateTimeFormat(f, { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }).format(closedAt);
    expect(mail).toContain(`se borró el ${madrid("es-ES")}, como pediste`); expect(mail).toContain(`was deleted on ${madrid("en-CA")}, as you requested`);
    expect(mail).toContain("/legal/privacy#borrar-cuenta");
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).toBeNull();
    expect((await rowOf(r.id)).status).toBe("DONE");
    expect((await run("run", r.id, "--confirm", r.id)).code).toBe(2); // ya cerrada
    expect((await run("show", r.id)).code).toBe(0);
  });

  it("si la cuenta ya no existe, run la cierra como GONE", async () => {
    const g = await guest.createGuestUser(); const r = await pending(g.id);
    await prisma.user.delete({ where: { id: g.id } });
    const { code, out } = await run("run", r.id, "--confirm", r.id);
    expect(code).toBe(0); expect(out).toContain("GONE"); expect((await rowOf(r.id)).status).toBe("GONE");
  });

  it("list --json: solo las pendientes, una línea de JSON, sin el usuario", async () => {
    const before: string[] = JSON.parse((await run("list", "--json")).out).requests.map((x: Listed) => x.id);
    const s = await scenario(prisma); const g = await guest.createGuestUser();
    const odd = await prisma.user.create({ data: { discordId: "740000000000000001", discordUsername: "Mal\u001b[31m\nnombre", email: "raro@x.test" } });
    const ra = await pending(s.ana.id); const rg = await pending(g.id, "web"); const ro = await pending(odd.id);
    const closed = await pending(s.bea.id); await reqs.cancelPendingRequest(prisma, s.bea.id);
    const { code, out } = await run("list", "--json");
    expect(code).toBe(0); expect(out.split("\n")).toHaveLength(1); expect(out).not.toContain("\u001b");
    const parsed = JSON.parse(out);
    expect(typeof parsed.generatedAt).toBe("string");
    const mine: Listed[] = parsed.requests.filter((x: Listed) => !before.includes(x.id));
    expect(mine.map((x) => x.id).sort()).toEqual([ra.id, rg.id, ro.id].sort());
    expect(mine.map((x) => x.id)).not.toContain(closed.id);
    const by = (id: string) => mine.find((x) => x.id === id);
    expect(by(ra.id)).toEqual({ id: ra.id, userId: s.ana.id, isGuest: false, accountExists: true, via: "app", requestedAt: ra.requestedAt.toISOString(), deadline: ra.deadline.toISOString(), deviceSince: null });
    expect(by(rg.id)).toMatchObject({ userId: g.id, isGuest: true, via: "web" });
    expect(by(ro.id)).toMatchObject({ isGuest: false });
    expect(out).not.toContain(s.ana.discordUsername); expect(out).not.toContain("username");
    const human = (await run("list")).out;
    expect(human).toContain(ra.id); expect(human).not.toContain("\u001b"); expect(human).not.toContain("[31m");
    const shownOdd = (await run("show", ro.id)).out; // un usuario raro tampoco llega a la terminal por «show»
    expect(shownOdd).toContain("cuenta de Discord"); expect(shownOdd).not.toContain("\u001b"); expect(shownOdd).not.toContain("[31m");
  });

  it("cancel anula una pendiente y nada más", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    expect((await run("cancel", r.id)).code).toBe(0);
    expect(await rowOf(r.id)).toMatchObject({ status: "CANCELLED", pendingKey: null });
    expect((await run("cancel", r.id)).code).toBe(2);
    expect(await prisma.user.findUnique({ where: { id: s.ana.id } })).not.toBeNull();
  });

  it("create por correo exige que el remitente sea el correo de la cuenta", async () => {
    const s = await scenario(prisma); const g = await guest.createGuestUser();
    const user = s.ana.discordUsername;
    const wrong = await run("create", "--user", user, "--via", "email", "--from", "otro@correo.test");
    expect(wrong.code).toBe(2); expect(wrong.out + wrong.err).not.toContain(s.ana.email);
    expect((await run("create", "--user", user, "--via", "email")).code).toBe(2);
    expect((await run("create", "--user", s.bea.discordUsername, "--via", "email", "--from", s.bea.email)).code).toBe(2); // @discord.local no es un correo real
    expect((await run("create", "--user", g.id, "--via", "email", "--from", "guest@guest.invalid")).code).toBe(2);
    expect((await run("create", "--user", "nadie_asi", "--via", "email", "--from", "x@correo.test")).code).toBe(2);
    expect(await prisma.accountDeletionRequest.count({ where: { userId: { in: [s.ana.id, s.bea.id, g.id] } } })).toBe(0);
    const { code, out } = await run("create", "--user", user, "--via", "email", "--from", s.ana.email.toUpperCase());
    expect(code).toBe(0);
    const row = await prisma.accountDeletionRequest.findFirstOrThrow({ where: { userId: s.ana.id } });
    expect(row).toMatchObject({ via: "email", status: "PENDING", isGuest: false, deviceId: null });
    expect(out).toContain(row.id); expect(out).not.toContain(s.ana.email);
    for (const who of [s.ana.id, s.ana.discordId]) expect((await run("create", "--user", who, "--via", "email", "--from", s.ana.email)).code).toBe(0); // la misma solicitud
    expect(await prisma.accountDeletionRequest.count({ where: { userId: s.ana.id } })).toBe(1);
  });

  it("create por correo con el día en que llegó: el plazo cuenta desde ese día", async () => {
    const t = await discordUser(prisma, "tere", "tere@correo.test");
    const day = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    const create = (received: string) => run("create", "--user", t.id, "--via", "email", "--from", "tere@correo.test", "--received", received);
    for (const bad of [day(-2), day(20), "ayer", "2026-02-30"]) expect((await create(bad)).code, bad).toBe(2); // futura, de hace más de 14 días o que no es una fecha
    expect(await prisma.accountDeletionRequest.count({ where: { userId: t.id } })).toBe(0);
    expect((await create(day(3))).code).toBe(0);
    const { deletionDeadline, madridNoon } = await import("@/lib/account-deletion/deadline");
    const row = await prisma.accountDeletionRequest.findFirstOrThrow({ where: { userId: t.id } });
    expect(row.requestedAt.toISOString()).toBe(madridNoon(day(3))!.toISOString());
    expect(row.deadline.toISOString()).toBe(deletionDeadline(madridNoon(day(3))!).toISOString());
  });

  it("create por correo por la entrada estándar: el remitente llega tal cual y nunca se imprime", async () => {
    const raro = "o'brien+`x`$(y)|z@correo.test"; // válido en un correo; por argumentos pasaría por el sh -c de npx
    const t = await discordUser(prisma, "raro", raro);
    const hoy = new Date().toISOString().slice(0, 10);
    expect((await run("create", "--via", "email", "--stdin")).code).toBe(2);                                          // sin entrada estándar
    expect((await runIn(`${t.id}\n${raro}\n`, "create", "--via", "email", "--stdin")).code).toBe(2);                 // falta una línea
    expect((await runIn(`${t.id}\n${raro}\n${hoy}\nsobra\n`, "create", "--via", "email", "--stdin")).code).toBe(2);  // sobra una
    expect((await runIn(`${t.id}\nraro\tx@correo.test\n${hoy}\n`, "create", "--via", "email", "--stdin")).code).toBe(2); // carácter de control
    expect((await runIn(`${t.id}\notro@correo.test\n${hoy}\n`, "create", "--via", "email", "--stdin")).code).toBe(2);  // no es su correo
    expect(await prisma.accountDeletionRequest.count({ where: { userId: t.id } })).toBe(0);
    const ok = await runIn(`${t.id}\n${raro}\n${hoy}`, "create", "--via", "email", "--stdin");                        // la última línea, sin salto
    expect(ok.code).toBe(0); expect(ok.out + ok.err).not.toContain(raro);
    expect(await prisma.accountDeletionRequest.findFirstOrThrow({ where: { userId: t.id } })).toMatchObject({ via: "email", status: "PENDING" });
  });

  it("solicitud por correo: email saca antes el acuse, con el código, y show recuerda la espera y el código; en las demás no salen", async () => {
    const s = await scenario(prisma);
    expect((await run("create", "--user", s.ana.id, "--via", "email", "--from", s.ana.email)).code).toBe(0);
    const row = await prisma.accountDeletionRequest.findFirstOrThrow({ where: { userId: s.ana.id } });
    const code = row.id.slice(-8); // el código del acuse: los 8 últimos caracteres del id
    const out = (await run("email", row.id)).out;
    expect(out.split("@@CORREO@@\n")[0]).not.toContain(s.ana.email);
    const mail = out.split("@@CORREO@@\n")[1];
    expect(mail).toContain(`Para: ${s.ana.email}`);
    expect(mail).toContain("ACUSE (mandar hoy a la dirección de la cuenta");
    expect(mail).not.toContain("Tu cuenta de Avalon Tracker se borró el"); // la de «cuenta borrada» solo sale de run
    expect(mail).toContain("Hemos recibido por correo una solicitud de borrado"); expect(mail).toContain("We have received by email a request to delete");
    const acuse = mail.slice(mail.indexOf("ACUSE"));
    expect(acuse).toContain(`responde a este correo con este código: ${code}`); expect(acuse).toContain(`reply to this email with this code: ${code}`);
    expect(acuse).toMatch(/como muy tarde el \d{2}\/\d{2}\/\d{4}\./); expect(acuse).toMatch(/by \d{4}-\d{2}-\d{2} at the latest/); // dd/mm/aaaa en español, aaaa-mm-dd en inglés
    const shown = (await run("show", row.id)).out;
    expect(shown).toContain("AVISO: solicitud por correo"); expect(shown).toContain(`citando el código ${code}`); expect(shown).toContain(`no fue él, cancel ${row.id}`);
    const other = await scenario(prisma); const r2 = await pending(other.ana.id);
    expect((await run("email", r2.id)).code).toBe(2); // email solo es para el acuse de las solicitudes por correo
    expect((await run("show", r2.id)).out).not.toContain("solicitud por correo");
  });

  it("create tras restaurar una copia: solo con el id exacto de la cuenta", async () => {
    const s = await scenario(prisma);
    expect((await run("create", "--user", s.ana.discordUsername, "--via", "restore")).code).toBe(2);
    expect((await run("create", "--user", s.ana.id, "--via", "otra-cosa")).code).toBe(2);
    expect((await run("create", "--user", s.ana.id, "--via", "restore")).code).toBe(0);
    expect((await prisma.accountDeletionRequest.findFirstOrThrow({ where: { userId: s.ana.id } })).via).toBe("restore");
  });

  it("done --json: los borrados hechos con su cuenta, para poder repetirlos tras restaurar una copia", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    await run("run", r.id, "--confirm", r.id);
    const { code, out } = await run("done", "--json");
    expect(code).toBe(0); expect(out.split("\n")).toHaveLength(1);
    expect(JSON.parse(out).done).toContainEqual({ id: r.id, userId: s.ana.id, closedAt: (await rowOf(r.id)).closedAt!.toISOString() });
  });

  it("email: solo para el acuse de una solicitud por correo pendiente; la de «cuenta borrada» no sale antes de run", async () => {
    const s = await scenario(prisma); const r = await pending(s.ana.id);
    expect((await run("email", r.id)).code).toBe(2);                       // por la app: no hay acuse
    const g = await guest.createGuestUser(); const r3 = await pending(g.id);
    expect((await run("email", r3.id)).code).toBe(2);
    expect((await run("create", "--user", s.bea.id, "--via", "email", "--from", "x@y.test")).code).toBe(2); // sin correo real
  });

  it("run de una cuenta sin correo real o de invitado no saca la marca ni ninguna plantilla", async () => {
    const s = await scenario(prisma); const r = await pending(s.bea.id);
    const out = (await run("run", r.id, "--confirm", r.id)).out;
    expect(out).toContain("DONE"); expect(out).not.toContain("@@CORREO@@"); expect(out).not.toContain("Para:");
    const g = await guest.createGuestUser(); const r3 = await pending(g.id);
    const og = (await run("run", r3.id, "--confirm", r3.id)).out;
    expect(og).toContain("era de: invitado"); expect(og).not.toContain("@@CORREO@@");
  });
});
