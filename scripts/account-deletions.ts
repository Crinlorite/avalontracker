// Solicitudes de borrado de cuenta (sección «Borrar tu cuenta» de /legal/privacy).
// Pedir el borrado desde la app o la web no borra nada: crea una solicitud
// pendiente. Esta orden las revisa y las ejecuta, a mano y con confirmación:
//
//   npx tsx scripts/account-deletions.ts list [--json]          pendientes
//   npx tsx scripts/account-deletions.ts show <id>               simulación: no toca nada
//   npx tsx scripts/account-deletions.ts run <id> --confirm <id> borra la cuenta y cierra la solicitud
//   npx tsx scripts/account-deletions.ts cancel <id>             anula una pendiente
//   npx tsx scripts/account-deletions.ts create --user <id|discordId|usuario> --via email --from <remitente> [--received AAAA-MM-DD]
//   npx tsx scripts/account-deletions.ts create --via email --stdin   (usuario, remitente y día, una línea cada uno)
//   npx tsx scripts/account-deletions.ts create --user <id de cuenta> --via restore
//   npx tsx scripts/account-deletions.ts done [--json]           borrados hechos con su cuenta (menos de 7 meses)
//   npx tsx scripts/account-deletions.ts email <id>              acuse de una solicitud por correo (dirección y plantilla)
//
// Dentro del contenedor, con su DATABASE_URL. La salida son identificadores,
// fechas y recuentos: nunca nombres de mapas ni textos del usuario, ni su @usuario.
// La dirección de correo y sus plantillas van solo detrás de la línea @@CORREO@@,
// para que quien lo lance las guarde aparte. Códigos de salida: 0 hecho, 1 fallo
// inesperado, 2 uso incorrecto o petición rechazada (nada cambiado).
//
// Imports relativos (no alias «@/»): en la imagen tsx no resuelve los paths de tsconfig.
import { parseArgs } from "node:util";
import { PrismaClient, type AccountDeletionRequest } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { planDeletion, type DeletionSummary } from "../src/lib/account-deletion/delete-account";
import { madridDay, madridNoon } from "../src/lib/account-deletion/deadline";
import { DELETED_USER_DISCORD_ID } from "../src/lib/account-deletion/ghost";
import {
  cancelRequestById, createDeletionRequest, NoAccountError, RECORD_KEEP_MS, REQUEST_ID_RE,
} from "../src/lib/account-deletion/requests";
import { NotPendingError, runDeletionRequest } from "../src/lib/account-deletion/run";

type Io = { out(line: string): void; err(line: string): void; readStdin?: () => Promise<string> };

const DAY_MS = 24 * 60 * 60 * 1000;
const FAKE_EMAIL = /@(discord\.local|guest\.invalid|avalontracker\.invalid)$/i;

class UsageError extends Error {}

const web = () => (process.env.NEXT_PUBLIC_APP_URL || process.env.AUTH_URL || "https://avalontracker.app").replace(/\/+$/, "");
const daysAgo = (d: Date) => Math.max(0, Math.floor((Date.now() - d.getTime()) / DAY_MS));
const esDate = (day: string) => day.split("-").reverse().join("/"); // AAAA-MM-DD → dd/mm/aaaa
const isRealEmail = (email: string) => !FAKE_EMAIL.test(email);
const code = (requestId: string) => requestId.slice(-8);

type Owner = { exists: boolean; isGuest: boolean; email: string | null };

async function ownerOf(prisma: PrismaClient, r: AccountDeletionRequest): Promise<Owner> {
  const u = r.userId ? await prisma.user.findUnique({ where: { id: r.userId }, select: { isGuest: true, email: true } }) : null;
  if (!u) return { exists: false, isGuest: r.isGuest, email: null };
  return { exists: true, isGuest: u.isGuest, email: u.email };
}
// De quién es: el «sí» se da delante de esto. Nunca texto libre del usuario.
// Sin datos de la persona: lo que imprime este script lo ve la sesión que lo lanza (decidido el 1-dic).
const who = (o: Owner) => (o.isGuest ? "invitado" : "cuenta de Discord");
// Lo que va detrás de esta línea (la dirección y las plantillas de correo) no se enseña: el lanzador lo guarda en un
// fichero que solo lee root y que se borra solo.
const PRIVATE_MARK = "@@CORREO@@";

function summaryLines(s: DeletionSummary): string[] {
  return [
    `mapas personales, enteros: ${s.personalMaps} (${s.personalMapRoutes} rutas)`,
    `rutas suyas en mapas de otros, a la papelera: ${s.routesTrashed} (${s.hopsTrashed} saltos)`,
    `notas que se vacían: rutas ${s.routeNotesCleared} · saltos ${s.hopNotesCleared} · partes del ancla ${s.anchorNotesCleared}`,
    `«quién» que se quita: rutas desactivadas ${s.disabledByCleared} · saltos marcados ${s.statusSetByCleared}`,
    `líneas de auditoría: ${s.auditLines} · enlaces de compartir: ${s.shareLinks} · clanes de Discord: ${s.discordClans}`,
    `dispositivos: ${s.devices} · membresías: ${s.memberships}`,
  ];
}

function header(r: AccountDeletionRequest, o: Owner): string[] {
  const device = r.deviceSince ? `dispositivo vinculado hace ${daysAgo(r.deviceSince)} días` : "sin dispositivo";
  return [
    `Solicitud ${r.id} · ${who(o)} · vía ${r.via} · ${r.status}`,
    `pedida el ${madridDay(r.requestedAt)} (hace ${daysAgo(r.requestedAt)} días) · plazo: ${madridDay(r.deadline)} · ${device}`,
  ];
}

function requestId(v: string | undefined): string {
  if (!v || !REQUEST_ID_RE.test(v)) throw new UsageError("id de solicitud no válido");
  return v;
}

async function findRequest(prisma: PrismaClient, id: string): Promise<AccountDeletionRequest> {
  const r = await prisma.accountDeletionRequest.findUnique({ where: { id } });
  if (!r) throw new UsageError(`no existe la solicitud ${id}`);
  return r;
}

async function list(prisma: PrismaClient, io: Io, json: boolean) {
  const rows = await prisma.accountDeletionRequest.findMany({ where: { status: "PENDING" }, orderBy: { requestedAt: "asc" } });
  const items = [];
  for (const r of rows) items.push({ r, o: await ownerOf(prisma, r) });
  if (json) {
    io.out(JSON.stringify({
      generatedAt: new Date().toISOString(),
      requests: items.map(({ r, o }) => ({
        id: r.id, userId: r.userId, isGuest: o.isGuest, accountExists: o.exists, via: r.via,
        requestedAt: r.requestedAt.toISOString(), deadline: r.deadline.toISOString(), deviceSince: r.deviceSince?.toISOString() ?? null,
      })),
    }));
    return;
  }
  if (!items.length) io.out("No hay solicitudes pendientes.");
  for (const { r, o } of items) {
    const device = r.deviceSince ? `dispositivo de hace ${daysAgo(r.deviceSince)} días` : "sin dispositivo";
    io.out(`${r.id} · ${who(o)} · ${r.via} · hace ${daysAgo(r.requestedAt)} días · plazo ${madridDay(r.deadline)} · ${device}`);
  }
}

async function show(prisma: PrismaClient, io: Io, id: string) {
  const r = await findRequest(prisma, id);
  const o = await ownerOf(prisma, r);
  for (const l of header(r, o)) io.out(l);
  if (r.status !== "PENDING") {
    io.out(`cerrada el ${r.closedAt ? madridDay(r.closedAt) : "?"}`);
    if (r.summary) for (const l of summaryLines(r.summary as DeletionSummary)) io.out(l);
    return;
  }
  if (!o.exists) {
    io.out("La cuenta ya no existe: «run» cerrará la solicitud como GONE.");
    io.out(`Para cerrarla: run ${r.id} --confirm ${r.id}`);
    return;
  }
  io.out(`correo real: ${o.email && isRealEmail(o.email) ? "sí" : "no"}`);
  const plan = await planDeletion(prisma, r.userId!);
  for (const l of summaryLines(plan.summary)) io.out(l);
  for (const clanId of plan.discordClanIds) {
    const admins = await prisma.clanMember.count({ where: { clanId, appRole: "ADMIN", userId: { not: r.userId! } } });
    const roles = await prisma.clanRoleMapping.count({ where: { clanId, appRole: "ADMIN" } });
    io.out(`AVISO: el clan ${clanId} se queda sin ADMIN permanente (otros ADMIN conocidos: ${admins} · roles de Discord con ADMIN: ${roles})`);
  }
  if (r.via === "email") {
    io.out(`AVISO: solicitud por correo: no ejecutar hasta que pasen 7 días desde el acuse (su fecha está en acuses.txt), aunque pase del plazo; antes, solo si el dueño responde que fue él citando el código ${code(r.id)} y su respuesta pasa la comprobación de cabeceras; si responde que no fue él, cancel ${r.id} ese mismo día (email ${r.id})`);
  }
  io.out(`Para borrar: run ${r.id} --confirm ${r.id}`);
}

async function runOne(prisma: PrismaClient, io: Io, id: string, confirm: string | undefined) {
  if (confirm !== id) throw new UsageError("hace falta --confirm con el mismo id");
  const r = await findRequest(prisma, id);
  const o = await ownerOf(prisma, r); // antes de borrar: después ya no se sabría de quién era
  const out = await runDeletionRequest(prisma, id);
  io.out(`Solicitud ${id} cerrada: ${out.status}`);
  io.out(`era de: ${who(o)} · vía ${r.via}`);
  if (out.summary) for (const l of summaryLines(out.summary)) io.out(l);
  else io.out("La cuenta ya no existía: no había nada que borrar.");
  // «Hecho» solo lo dice el servidor: la plantilla de «cuenta borrada» sale aquí, al cerrar como DONE, con su fecha.
  if (out.status === "DONE" && !o.isGuest && o.email && isRealEmail(o.email)) {
    const closed = await prisma.accountDeletionRequest.findUnique({ where: { id }, select: { closedAt: true } });
    io.out(PRIVATE_MARK);
    io.out(`Para: ${o.email}`);
    io.out("");
    io.out("CUENTA BORRADA (mandar hoy a esa dirección):");
    io.out("");
    for (const l of deletedTemplate(madridDay(closed?.closedAt ?? new Date()))) io.out(l);
  }
}

function checkSender(from: string) {
  const at = from.lastIndexOf("@");
  if (/[\u0000-\u001f\u007f]/.test(from) || from.length > 320 || at <= 0 || at === from.length - 1) {
    throw new UsageError("el remitente no es una dirección válida");
  }
}

async function createByEmail(prisma: PrismaClient, io: Io, user: string, from: string | undefined, received: string | undefined) {
  if (!from) throw new UsageError("hace falta --from con el remitente");
  checkSender(from);
  const found = await prisma.user.findMany({
    where: { OR: [{ id: user }, { discordId: user }, { discordUsername: user }], NOT: { discordId: DELETED_USER_DISCORD_ID } },
    select: { id: true, email: true },
  });
  if (found.length !== 1) throw new UsageError(`${found.length} cuentas coinciden; usa el id de la cuenta`);
  const u = found[0];
  if (!isRealEmail(u.email)) throw new UsageError("la cuenta no tiene un correo real: no se puede pedir por correo");
  if (u.email.toLowerCase() !== from.toLowerCase()) throw new UsageError("El remitente no coincide con el correo de la cuenta");
  let now = new Date();
  if (received !== undefined) {
    const noon = madridNoon(received);
    if (!noon) throw new UsageError("--received tiene que ser una fecha AAAA-MM-DD");
    if (received > madridDay(now)) throw new UsageError("--received no puede ser posterior a hoy");
    if (received < madridDay(new Date(now.getTime() - 14 * DAY_MS))) throw new UsageError("--received es de hace más de 14 días");
    if (noon.getTime() < now.getTime()) now = noon;
  }
  const { request, created } = await createDeletionRequest(prisma, { userId: u.id, via: "email", now });
  io.out(created ? `Solicitud ${request.id} creada · plazo ${madridDay(request.deadline)}` : `Ya había una solicitud pendiente: ${request.id} · plazo ${madridDay(request.deadline)}`);
  io.out(`Ahora: email ${request.id} (acuse a la dirección de la cuenta)`);
}

async function createByStdin(prisma: PrismaClient, io: Io) {
  if (!io.readStdin) throw new UsageError("--stdin necesita la entrada estándar");
  const lines = (await io.readStdin()).replace(/\n$/, "").split("\n");
  if (lines.length !== 3) throw new UsageError("--stdin espera tres líneas: usuario, remitente y día de llegada");
  const [user, from, received] = lines;
  await createByEmail(prisma, io, user, from, received);
}

async function createRestore(prisma: PrismaClient, io: Io, user: string | undefined) {
  if (!user || !REQUEST_ID_RE.test(user)) throw new UsageError("con --via restore, --user tiene que ser el id exacto de la cuenta");
  const { request, created } = await createDeletionRequest(prisma, { userId: user, via: "restore" });
  io.out(created ? `Solicitud ${request.id} creada (restore) · plazo ${madridDay(request.deadline)}` : `Ya había una solicitud pendiente: ${request.id}`);
}

async function done(prisma: PrismaClient, io: Io, json: boolean) {
  const rows = await prisma.accountDeletionRequest.findMany({
    where: { status: "DONE", userId: { not: null }, closedAt: { gte: new Date(Date.now() - RECORD_KEEP_MS) } },
    orderBy: { closedAt: "asc" }, select: { id: true, userId: true, closedAt: true },
  });
  const items = rows.map((r) => ({ id: r.id, userId: r.userId!, closedAt: r.closedAt!.toISOString() }));
  if (json) io.out(JSON.stringify({ done: items }));
  else if (!items.length) io.out("No hay borrados hechos con la cuenta guardada.");
  else for (const d of items) io.out(`${d.id} · cuenta ${d.userId} · cerrada ${d.closedAt}`);
}

function deletedTemplate(day: string): string[] {
  return [
    "Asunto: Tu cuenta de Avalon Tracker se ha borrado", "",
    "Hola:", "",
    `Tu cuenta de Avalon Tracker se borró el ${esDate(day)}, como pediste. Hemos borrado del servidor tu cuenta, tus mapas personales, las rutas que añadiste a mapas de otros y tus dispositivos vinculados. Qué se borra y qué no: ${web()}/legal/privacy#borrar-cuenta`, "",
    "Las rutas guardadas en tu móvil siguen en él, sin sincronizar. Si vuelves a entrar, empezarás con una cuenta nueva y vacía.", "",
    "Si no pediste tú el borrado, responde a este correo.", "",
    "Avalon Tracker · Crintech Studios", "",
    "---", "",
    "Subject: Your Avalon Tracker account has been deleted", "",
    "Hello,", "",
    `Your Avalon Tracker account was deleted on ${day}, as you requested. We have deleted from the server your account, your personal maps, the routes you added to other people's maps and your linked devices. What is deleted and what is not: ${web()}/legal/privacy#borrar-cuenta`, "",
    "Routes saved on your phone are still there, not synced. If you sign in again, you will start with a new, empty account.", "",
    "If you did not request this deletion, reply to this email.", "",
    "Avalon Tracker · Crintech Studios",
  ];
}

function ackTemplate(deadlineDay: string, c: string): string[] {
  return [
    "Asunto: Hemos recibido una solicitud de borrado de tu cuenta de Avalon Tracker", "",
    "Hola:", "",
    `Hemos recibido por correo una solicitud de borrado de tu cuenta de Avalon Tracker. La borraremos como muy tarde el ${esDate(deadlineDay)}. Qué se borra y qué no: ${web()}/legal/privacy#borrar-cuenta`, "",
    "Si no has sido tú, responde a este correo o anula la solicitud desde la app o la web: verás un aviso con el botón «Anular la solicitud».", "",
    `Si has sido tú y quieres que la hagamos antes, responde a este correo con este código: ${c}`, "",
    "Avalon Tracker · Crintech Studios", "",
    "---", "",
    "Subject: We have received a request to delete your Avalon Tracker account", "",
    "Hello,", "",
    `We have received by email a request to delete your Avalon Tracker account. We will delete it by ${deadlineDay} at the latest. What is deleted and what is not: ${web()}/legal/privacy#borrar-cuenta`, "",
    "If it was not you, reply to this email or cancel the request from the app or the website: you will see a notice with a \"Cancel the request\" button.", "",
    `If it was you and you want us to do it sooner, reply to this email with this code: ${c}`, "",
    "Avalon Tracker · Crintech Studios",
  ];
}

async function email(prisma: PrismaClient, io: Io, id: string) {
  const r = await findRequest(prisma, id);
  if (r.status !== "PENDING") throw new UsageError("la solicitud no está pendiente");
  const o = await ownerOf(prisma, r);
  if (r.via !== "email") throw new UsageError("email solo saca el acuse de una solicitud por correo; la plantilla de «cuenta borrada» la da run al terminar");
  if (!o.exists || o.isGuest || !o.email || !isRealEmail(o.email)) throw new UsageError("la cuenta no tiene un correo real");
  io.out(PRIVATE_MARK);
  io.out(`Para: ${o.email}`);
  io.out("");
  io.out("ACUSE (mandar hoy a la dirección de la cuenta, nunca al remitente ni a un «Responder a»):");
  io.out("");
  for (const l of ackTemplate(madridDay(r.deadline), code(r.id))) io.out(l);
}

export async function main(argv: string[], io: Io, prisma: PrismaClient): Promise<number> {
  try {
    const { values: v, positionals: p } = parseArgs({
      args: argv, allowPositionals: true, strict: true,
      options: {
        json: { type: "boolean" }, confirm: { type: "string" }, user: { type: "string" }, via: { type: "string" },
        from: { type: "string" }, received: { type: "string" }, stdin: { type: "boolean" },
      },
    });
    const [cmd, arg, ...extra] = p;
    const only = (...allowed: string[]) => {
      if (extra.length) throw new UsageError("sobran argumentos");
      for (const k of Object.keys(v)) if (!allowed.includes(k)) throw new UsageError(`--${k} no vale con «${cmd}»`);
    };
    switch (cmd) {
      case "list": only("json"); if (arg !== undefined) throw new UsageError("sobran argumentos"); await list(prisma, io, !!v.json); return 0;
      case "done": only("json"); if (arg !== undefined) throw new UsageError("sobran argumentos"); await done(prisma, io, !!v.json); return 0;
      case "show": only(); await show(prisma, io, requestId(arg)); return 0;
      case "email": only(); await email(prisma, io, requestId(arg)); return 0;
      case "run": only("confirm"); await runOne(prisma, io, requestId(arg), v.confirm); return 0;
      case "cancel": {
        only();
        const id = requestId(arg);
        if (!(await cancelRequestById(prisma, id))) throw new UsageError("la solicitud no estaba pendiente");
        io.out(`Solicitud ${id} anulada.`);
        return 0;
      }
      case "create": {
        if (arg !== undefined) throw new UsageError("sobran argumentos");
        if (v.via === "email" && v.stdin) { only("via", "stdin"); await createByStdin(prisma, io); return 0; }
        if (v.via === "email") { only("via", "user", "from", "received"); if (!v.user) throw new UsageError("hace falta --user"); await createByEmail(prisma, io, v.user, v.from, v.received); return 0; }
        if (v.via === "restore") { only("via", "user"); await createRestore(prisma, io, v.user); return 0; }
        throw new UsageError("--via tiene que ser email o restore");
      }
      default:
        throw new UsageError("órdenes: list, show, run, cancel, create, done, email");
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof NotPendingError || e instanceof NoAccountError) { io.err(`account-deletions: ${e.message}`); return 2; }
    if (e instanceof TypeError && (e as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) { io.err(`account-deletions: ${e.message}`); return 2; }
    io.err(e instanceof Error ? (e.stack ?? e.message) : String(e));
    return 1;
  }
}

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(typeof c === "string" ? Buffer.from(c) : c);
  return Buffer.concat(chunks).toString("utf8");
}

if (process.env.VITEST !== "true" && process.argv[1]?.includes("account-deletions")) {
  const url = process.env.DATABASE_URL;
  if (!url) { console.error("account-deletions: falta DATABASE_URL"); process.exit(2); }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  main(process.argv.slice(2), { out: (l) => console.log(l), err: (l) => console.error(l), readStdin: () => readAll(process.stdin) }, prisma)
    .then(async (codeOut) => { await prisma.$disconnect(); process.exit(codeOut); })
    .catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
}
