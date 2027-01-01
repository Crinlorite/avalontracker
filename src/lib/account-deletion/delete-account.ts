// Borrado de una cuenta (decisión D1-C). Sus mapas personales se borran enteros;
// sus rutas en mapas de otros van a la papelera, sin nota y a nombre de la
// cuenta fantasma; los textos que escribió en lo de otros se vacían; la
// auditoría pasa a la fantasma sin detalles. Pedir no llama a esto: solo lo
// ejecuta, a mano, scripts/account-deletions.ts (y la purga de invitados).
import { Prisma } from "../../generated/prisma/client";
import { ensureGhost } from "./ghost";
import { anchorNotesAuthor } from "./anchor-author";

export type DeletionSummary = {
  personalMaps: number;        // mapas personales borrados enteros
  personalMapRoutes: number;   // rutas que había en ellos (de cualquiera)
  routesTrashed: number;       // rutas suyas en mapas de otros, a la papelera
  hopsTrashed: number;         // saltos de esas rutas
  routeNotesCleared: number;   // notas de rutas de otros que seguían siendo las que escribió
  hopNotesCleared: number;     // notas de saltos de rutas de otros (las que escribió y las de los saltos que marcó)
  anchorNotesCleared: number;  // partes del ancla
  disabledByCleared: number;   // rutas de otros que desactivó: «quién» a null
  statusSetByCleared: number;  // saltos de rutas de otros que marcó: «quién» a null
  auditLines: number;          // líneas de auditoría: a la fantasma y sin details
  shareLinks: number;          // enlaces de compartir que creó fuera de sus mapas personales
  discordClans: number;        // clanes de Discord que creó: el creador pasa a la fantasma
  devices: number;
  memberships: number;
};
export type DeletionPlan = {
  summary: DeletionSummary;
  personalMapIds: string[];
  ownRouteIds: string[];       // rutas suyas en mapas que no se borran
  routeNoteIds: string[];      // rutas de otros cuya nota actual escribió él
  hopNoteIds: number[];        // saltos de rutas de otros cuya nota hay que vaciar
  anchorClanIds: string[];
  shares: { id: string; clanId: string }[];
  discordClanIds: string[];
};
export type DeletionResult = { summary: DeletionSummary; stamp: Date; touched: { routeIds: string[]; hopIds: number[] } };

export class AccountNotFoundError extends Error {
  constructor() { super("No existe esa cuenta"); this.name = "AccountNotFoundError"; }
}

/** Margen del sello de sincronización sobre el reloj (ver deleteAccount, paso 11). */
export const SYNC_STAMP_AHEAD_MS = 5_000;

type Db = Prisma.TransactionClient;

function detailString(details: Prisma.JsonValue | null, key: string): string | null {
  if (!details || typeof details !== "object" || Array.isArray(details)) return null;
  const v = (details as Record<string, Prisma.JsonValue>)[key];
  return typeof v === "string" && v !== "" ? v : null;
}

/** Quién escribió por última vez el texto que hay ahora (`current`: destino → texto), según la auditoría. */
async function textAuthors(db: Db, actions: string[], key: string, current: Map<string, string>): Promise<Map<string, string>> {
  const authors = new Map<string, string>();
  if (!current.size) return authors;
  const lines = await db.auditLog.findMany({
    where: { action: { in: actions }, targetId: { in: [...current.keys()] } }, orderBy: { id: "desc" },
    select: { userId: true, targetId: true, details: true },
  });
  for (const l of lines) if (!authors.has(l.targetId!) && detailString(l.details, key) === current.get(l.targetId!)) authors.set(l.targetId!, l.userId);
  return authors;
}

/** Solo lee: qué tocaría el borrado. Lo usan la simulación y el propio borrado. */
export async function planDeletion(db: Db, userId: string): Promise<DeletionPlan> {
  const personal = await db.clan.findMany({ where: { createdById: userId, kind: "PERSONAL" }, select: { id: true } });
  const personalMapIds = personal.map((c) => c.id);
  const outside = { clanId: { notIn: personalMapIds } };

  const personalMapRoutes = await db.route.count({ where: { clanId: { in: personalMapIds } } });
  const ownRoutes = await db.route.findMany({ where: { createdById: userId, ...outside }, select: { id: true } });
  const ownRouteIds = ownRoutes.map((r) => r.id);
  const hopsTrashed = await db.routeHop.count({ where: { routeId: { in: ownRouteIds } } });

  // Sus líneas de auditoría fuera de los mapas que se borran (se filtran en memoria).
  const audit = await db.auditLog.findMany({ where: { userId, ...outside }, select: { action: true, targetId: true, details: true, clanId: true } });

  // Notas de rutas de otros que siguen siendo las que escribió él.
  const targets = (key: string, ...actions: string[]) =>
    [...new Set(audit.filter((a) => actions.includes(a.action) && a.targetId && detailString(a.details, key)).map((a) => a.targetId!))];
  const routeActions = ["ROUTE_UPDATE", "ROUTE_DISABLE"];
  const noteCandidates = await db.route.findMany({
    where: { id: { in: targets("notes", ...routeActions) }, createdById: { not: userId }, notes: { not: null }, ...outside },
    select: { id: true, notes: true },
  });
  const routeNoteAuthor = await textAuthors(db, routeActions, "notes", new Map(noteCandidates.map((r) => [r.id, r.notes!])));
  const routeNoteIds = noteCandidates.filter((r) => routeNoteAuthor.get(r.id) === userId).map((r) => r.id);

  // Notas de saltos de rutas de otros: las que escribió y, si no consta quién lo hizo, las de los saltos que marcó.
  const hopActions = ["HOP_STATUS_CHANGED", "HOP_EXTENDED"];
  const hopIdsFromAudit = targets("statusNote", ...hopActions).map(Number).filter((n) => Number.isInteger(n));
  const othersRoute = { createdById: { not: userId }, ...outside };
  const hopCandidates = await db.routeHop.findMany({
    where: { statusNote: { not: null }, route: othersRoute, OR: [{ statusSetById: userId }, { id: { in: hopIdsFromAudit } }] },
    select: { id: true, statusNote: true, statusSetById: true },
  });
  const hopNoteAuthor = await textAuthors(db, hopActions, "statusNote", new Map(hopCandidates.map((h) => [String(h.id), h.statusNote!])));
  const hopNoteIds = hopCandidates.filter((h) => (hopNoteAuthor.get(String(h.id)) ?? h.statusSetById) === userId).map((h) => h.id);

  // Partes del ancla: se vacía el que sigue siendo suyo (anchor-author.ts).
  const anchorCandidates = [...new Set(audit.filter((a) => a.action === "ANCHOR_STATUS_UPDATE").map((a) => a.clanId))];
  const anchorClanIds: string[] = [];
  for (const clanId of anchorCandidates) {
    const clan = await db.clan.findUnique({ where: { id: clanId }, select: { anchorNotes: true } });
    if (!clan?.anchorNotes) continue;
    const lines = await db.auditLog.findMany({
      where: { clanId, action: "ANCHOR_STATUS_UPDATE" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { userId: true, details: true },
    });
    if (anchorNotesAuthor(lines, clan.anchorNotes) === userId) anchorClanIds.push(clanId);
  }

  const shares = await db.mapShare.findMany({ where: { createdById: userId, ...outside }, select: { id: true, clanId: true } });
  const discord = await db.clan.findMany({ where: { createdById: userId, kind: "DISCORD" }, select: { id: true } });
  const discordClanIds = discord.map((c) => c.id);

  const summary: DeletionSummary = {
    personalMaps: personalMapIds.length,
    personalMapRoutes,
    routesTrashed: ownRouteIds.length,
    hopsTrashed,
    routeNotesCleared: routeNoteIds.length,
    hopNotesCleared: hopNoteIds.length,
    anchorNotesCleared: anchorClanIds.length,
    disabledByCleared: await db.route.count({ where: { disabledById: userId, ...othersRoute } }),
    statusSetByCleared: await db.routeHop.count({ where: { statusSetById: userId, route: othersRoute } }),
    auditLines: audit.length,
    shareLinks: shares.length,
    discordClans: discordClanIds.length,
    devices: await db.deviceToken.count({ where: { userId } }),
    memberships: await db.clanMember.count({ where: { userId } }),
  };
  return { summary, personalMapIds, ownRouteIds, routeNoteIds, hopNoteIds, anchorClanIds, shares, discordClanIds };
}

/** Sello de sincronización sobre lo tocado: va por delante del reloj (ver paso 11). */
async function stampTouched(db: Db, touched: DeletionResult["touched"]): Promise<Date> {
  const stamp = new Date(Date.now() + SYNC_STAMP_AHEAD_MS);
  await db.route.updateMany({ where: { id: { in: touched.routeIds } }, data: { updatedAt: stamp, contentAt: null, hopsAt: null, version: { increment: 1 } } });
  await db.routeHop.updateMany({ where: { id: { in: touched.hopIds } }, data: { updatedAt: stamp } });
  return stamp;
}

/** Borra la cuenta dentro de la transacción de quien llama. Lo último que escribe es el sello de sincronización. */
export async function deleteAccount(tx: Db, userId: string, now: Date = new Date()): Promise<DeletionResult> {
  // 1. La fantasma nunca se borra; una cuenta que no existe, tampoco.
  const ghost = await ensureGhost(tx);
  if (ghost.id === userId) throw new Error("La cuenta «usuario eliminado» no se borra");
  if (!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new AccountNotFoundError();

  // 2. Qué se toca (lo mismo que enseña la simulación).
  const plan = await planDeletion(tx, userId);
  const ownHops = await tx.routeHop.findMany({ where: { routeId: { in: plan.ownRouteIds } }, select: { id: true } });

  // 3. Mapas personales enteros: la cascada se lleva rutas, saltos, enlaces, membresías y auditoría.
  await tx.clan.deleteMany({ where: { id: { in: plan.personalMapIds } } });

  // 4. Sus rutas en mapas de otros, a la papelera (la que ya estaba conserva su fecha), sin nota y a nombre de la fantasma.
  await tx.route.updateMany({ where: { id: { in: plan.ownRouteIds }, deletedAt: null }, data: { deletedAt: now } });
  await tx.route.updateMany({ where: { id: { in: plan.ownRouteIds } }, data: { notes: null, createdById: ghost.id, disabledById: null } });
  await tx.routeHop.updateMany({ where: { routeId: { in: plan.ownRouteIds }, deletedAt: null }, data: { deletedAt: now } });
  await tx.routeHop.updateMany({ where: { routeId: { in: plan.ownRouteIds } }, data: { statusNote: null, statusSetById: null } });

  // 5. Textos suyos en lo de otros.
  await tx.route.updateMany({ where: { id: { in: plan.routeNoteIds } }, data: { notes: null } });
  await tx.routeHop.updateMany({ where: { id: { in: plan.hopNoteIds } }, data: { statusNote: null } });
  await tx.clan.updateMany({ where: { id: { in: plan.anchorClanIds } }, data: { anchorNotes: null } });

  // 6. «Quién» desactivó o marcó (el SET NULL automático no vaciaría las notas: va a mano y antes).
  await tx.route.updateMany({ where: { disabledById: userId }, data: { disabledById: null } });
  await tx.routeHop.updateMany({ where: { statusSetById: userId }, data: { statusSetById: null } });

  // 7. Auditoría: a la fantasma y sin detalles.
  await tx.auditLog.updateMany({ where: { userId }, data: { userId: ghost.id, details: Prisma.DbNull } });

  // 8. Enlaces que creó fuera de sus mapas, con las membresías que nacieron de ellos.
  for (const s of plan.shares) await tx.clanMember.deleteMany({ where: { clanId: s.clanId, roleSource: `share:${s.id}` } });
  await tx.mapShare.deleteMany({ where: { id: { in: plan.shares.map((s) => s.id) } } });

  // 9. Clanes que creó: siguen, a nombre de la fantasma.
  await tx.clan.updateMany({ where: { createdById: userId }, data: { createdById: ghost.id } });

  // 10. La cuenta (dispositivos y membresías caen en cascada).
  await tx.user.delete({ where: { id: userId } });

  // 11. Sello de sincronización, lo último. La bajada de la app toma serverTime ANTES de
  // consultar y lo guarda como cursor: una fila con updatedAt anterior a un serverTime ya
  // entregado no bajaría nunca. Por delante del commit, baja en la siguiente sincronización.
  const touched = {
    routeIds: [...new Set([...plan.ownRouteIds, ...plan.routeNoteIds])],
    hopIds: [...new Set([...ownHops.map((h) => h.id), ...plan.hopNoteIds])],
  };
  const stamp = await stampTouched(tx, touched);
  return { summary: plan.summary, stamp, touched };
}

/** Tras el commit: si el commit llegó después del sello, vuelve a sellar. Devuelve el sello vigente. */
export async function restampAfterCommit(db: Db, result: DeletionResult): Promise<Date> {
  let stamp = result.stamp;
  for (let i = 0; i < 3 && Date.now() >= stamp.getTime(); i++) stamp = await stampTouched(db, result.touched);
  return stamp;
}
