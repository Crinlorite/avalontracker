// Sincronización por mapa (spec §6): identidad por id de cliente (rutas) y
// clave natural (saltos); «el servidor manda»: una fila cuyo updatedAt en
// el servidor no coincide con baseUpdatedAt se rechaza como stale.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { logAudit } from "@/lib/audit";
import { Prisma, type AppRole } from "@/generated/prisma/client";
import { isErasedRoute } from "@/lib/account-deletion/ghost";
import { hasMinRole } from "@/lib/permissions";
import { isMovedHop, movedHopDeletedAt } from "@/lib/trash";
import { settledCursor, withMapLock, type Tx } from "@/lib/map-lock";
import { ownChange, routeContentAt } from "@/lib/route-version";

export const PULL_LIMIT = 500;
export const PUSH_LIMIT = 200;

const isoDate = z.string().datetime({ offset: true });
export const clientId = z.string().regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|c[a-z0-9]{20,30})$/);

export const routeChangeSchema = z.object({
  id: clientId,
  notes: z.string().max(200).nullable().optional(),
  status: z.enum(["ACTIVE", "DISABLED"]).optional(),
  deletedAt: isoDate.nullable().optional(),
  baseUpdatedAt: isoDate.optional(),
}).strict();

/** Portales abiertos que caben en una ruta, desde la web y desde el móvil. */
export const MAX_ROUTE_HOPS = 50;

export const hopChangeSchema = z.object({
  routeId: clientId,
  fromZone: z.string().min(1).max(100),
  toZone: z.string().min(1).max(100),
  // Posición para ordenar, no cuántos hay: al quitar y poner portales pasa de 49.
  order: z.number().int().min(0).max(9999),
  // Espejo de datos: se aceptan los tamaños heredados (2, 40) para no perder filas.
  portalSize: z.union([z.literal(2), z.literal(7), z.literal(20), z.literal(40)]),
  expiresAt: isoDate,
  status: z.enum(["ACTIVE", "EXPIRED", "COLLAPSED", "WATCHED"]).optional(),
  statusNote: z.string().max(100).nullable().optional(),
  deletedAt: isoDate.nullable().optional(),
  baseUpdatedAt: isoDate.optional(),
}).strict();

export const pushSchema = z.object({
  routes: z.array(routeChangeSchema).max(PUSH_LIMIT).default([]),
  hops: z.array(hopChangeSchema).max(PUSH_LIMIT).default([]),
}).strict().refine((b) => b.routes.length + b.hops.length <= PUSH_LIMIT, { message: `Lote de más de ${PUSH_LIMIT} filas` });

export type PushBatch = z.infer<typeof pushSchema>;
export type ChangeKey = { kind: "route"; id: string } | { kind: "hop"; routeId: string; fromZone: string; toZone: string };
export type RouteRow = { id: string; notes: string | null; status: string; disabledAt: string | null; deletedAt: string | null; createdAt: string; updatedAt: string };
export type HopRow = { id: number; routeId: string; fromZone: string; toZone: string; order: number; portalSize: number; expiresAt: string; status: string; statusNote: string | null; deletedAt: string | null; updatedAt: string };
export type PullResult = { routes: RouteRow[]; hops: HopRow[]; serverTime: string; hasMore: boolean; next: string | null };
export type PushResult = { applied: { key: ChangeKey; server: RouteRow | HopRow }[]; rejected: { key: ChangeKey; reason: "stale" | "not_in_map"; server?: RouteRow | HopRow }[]; serverTime: string };

export class UnknownZoneError extends Error {
  constructor(public zone: string) { super(`Zona desconocida: ${zone}`); }
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
// Compara instantes, no cadenas: el cliente puede reserializar (sin ms, con offset).
const sameInstant = (a: Date, b: string) => a.getTime() === new Date(b).getTime();
const routeRow = (r: { id: string; notes: string | null; status: string; disabledAt: Date | null; deletedAt: Date | null; createdAt: Date; updatedAt: Date }): RouteRow =>
  ({ id: r.id, notes: r.notes, status: r.status, disabledAt: iso(r.disabledAt), deletedAt: iso(r.deletedAt), createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });
const hopRow = (h: { id: number; routeId: string; order: number; portalSize: number; expiresAt: Date; status: string; statusNote: string | null; deletedAt: Date | null; updatedAt: Date; fromZone: { name: string }; toZone: { name: string } }): HopRow =>
  ({ id: h.id, routeId: h.routeId, fromZone: h.fromZone.name, toZone: h.toZone.name, order: h.order, portalSize: h.portalSize, expiresAt: h.expiresAt.toISOString(), status: h.status, statusNote: h.statusNote, deletedAt: iso(h.deletedAt), updatedAt: h.updatedAt.toISOString() });

// Bajada: filas con updatedAt > since, ascendente. Si alguna lista supera
// `limit`, se recorta a las filas anteriores al último instante y `next`
// apunta ahí (el cliente repite con since=next).
export async function pullChanges(clanId: string, since: Date | null, limit = PULL_LIMIT): Promise<PullResult> {
  const serverTime = await settledCursor(clanId);
  const changed = since ? { updatedAt: { gt: since } } : {};
  const [routes, hops] = await Promise.all([
    prisma.route.findMany({ where: { clanId, ...changed }, orderBy: { updatedAt: "asc" }, take: limit + 1 }),
    prisma.routeHop.findMany({
      where: { route: { clanId }, ...changed },
      orderBy: { updatedAt: "asc" },
      take: limit + 1,
      include: { fromZone: { select: { name: true } }, toZone: { select: { name: true } } },
    }),
  ]);
  const truncated = routes.length > limit || hops.length > limit;
  // Corte: el instante de la fila `limit`-ésima de la lista que desborda.
  // Se entregan las filas ANTERIORES al corte y `next` es el último
  // instante entregado: como `since` es exclusivo, la página siguiente
  // empieza justo en las filas del corte, sin perder ni repetir ninguna.
  let cutoff: Date | null = null;
  if (truncated) {
    const cut = (xs: { updatedAt: Date }[]) => (xs.length > limit ? xs[limit - 1].updatedAt : null);
    const candidates = [cut(routes), cut(hops)].filter((d): d is Date => d !== null);
    cutoff = new Date(Math.min(...candidates.map((d) => d.getTime())));
  }
  const keep = <T extends { updatedAt: Date }>(xs: T[]) => (cutoff ? xs.filter((x) => x.updatedAt < cutoff!) : xs);
  let keptRoutes = keep(routes);
  let keptHops = keep(hops);
  let next: Date | null = null;
  if (truncated) {
    if (keptRoutes.length + keptHops.length === 0) {
      // Todas las filas de la página comparten el instante del corte (p. ej.
      // una caducidad en bloque): se entregan TODAS las de ese instante,
      // aunque pasen de `limit`, y el cursor avanza a él. Recortarlas las
      // dejaría detrás de since=next para siempre.
      [keptRoutes, keptHops] = await Promise.all([
        prisma.route.findMany({ where: { clanId, updatedAt: cutoff! } }),
        prisma.routeHop.findMany({
          where: { route: { clanId }, updatedAt: cutoff! },
          include: { fromZone: { select: { name: true } }, toZone: { select: { name: true } } },
        }),
      ]);
      next = cutoff;
    } else {
      next = new Date(Math.max(...[...keptRoutes, ...keptHops].map((x) => x.updatedAt.getTime())));
    }
  }
  return { routes: keptRoutes.map(routeRow), hops: keptHops.map(hopRow), serverTime: serverTime.toISOString(), hasMore: truncated, next: next ? next.toISOString() : null };
}

// Lápida para un salto que el servidor no tiene (borrado y ya barrido, o que quien
// sube no puede crear). `not_in_map` queda para la ruta entera.
const missingHop = (h: PushBatch["hops"][number]): HopRow => {
  const now = new Date().toISOString();
  return { id: 0, routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone, order: h.order, portalSize: h.portalSize, expiresAt: new Date(h.expiresAt).toISOString(), status: h.status ?? "ACTIVE", statusNote: null, deletedAt: now, updatedAt: now };
};

// `role` es el de quien sube, con el mismo reparto que la web: EDITOR lo puede todo,
// CONTRIBUTOR crea y edita pero no borra ni restaura (sí vuelve a añadir un portal que se
// borró), y VIEWER nada. Lo que no puede se rechaza fila a fila con lo que hay en el servidor.
export async function applyChanges(clanId: string, userId: string, batch: PushBatch, role: AppRole): Promise<PushResult> {
  const canWrite = hasMinRole(role, "CONTRIBUTOR");
  const canDelete = hasMinRole(role, "EDITOR");
  const flips = (next: string | null | undefined, current: Date | null) => next !== undefined && !!next !== !!current;
  // La nota de un portal, a nombre de quien la escribe aunque luego otra persona cambie el estado.
  const logHopNote = (tx: Tx, hopId: number, status: string, statusNote: string) =>
    logAudit(clanId, userId, "HOP_STATUS_CHANGED", String(hopId), { via: "sync", status, statusNote }, tx);
  const applied: PushResult["applied"] = [];
  const rejected: PushResult["rejected"] = [];

  // Zonas por nombre → id (400 si alguna no existe).
  const names = new Set<string>();
  for (const h of batch.hops) { names.add(h.fromZone); names.add(h.toZone); }
  const zones = await prisma.zone.findMany({ where: { name: { in: [...names] } }, select: { id: true, name: true } });
  const zoneId = new Map(zones.map((z) => [z.name, z.id]));
  for (const n of names) if (!zoneId.has(n)) throw new UnknownZoneError(n);

  // Dentro de un lote gana la última aparición de cada clave.
  const routesById = new Map(batch.routes.map((r) => [r.id, r]));
  const hopsByKey = new Map(batch.hops.map((h) => [`${h.routeId}|${h.fromZone}|${h.toZone}`, h]));
  const touchedRoutes = new Set<string>();
  // Saltos que cambian aquí porque se borra o se restaura su ruta: lo que el mismo lote trae para ellos lleva la
  // versión de antes, que sigue valiendo si nadie más los ha tocado.
  const cascaded = new Map<number, { before: Date; after: Date }>();

  // Fila a fila, cada una en su transacción y con el mapa cerrado: lo que se compara con
  // `baseUpdatedAt` es lo mismo que se escribe, y la ruta va siempre con sus saltos.
  type Outcome = { applied: PushResult["applied"][number] } | { rejected: PushResult["rejected"][number] };
  const settle = (o: Outcome) => { if ("applied" in o) applied.push(o.applied); else rejected.push(o.rejected); };

  for (const r of routesById.values()) {
    const key: ChangeKey = { kind: "route", id: r.id };
    const apply = async (tx: Tx): Promise<Outcome> => {
      const existing = await tx.route.findUnique({ where: { id: r.id }, include: { createdBy: { select: { discordId: true } } } });
      // Una ruta borrada con su cuenta (papelera + fantasma) no vuelve: como si no fuera de este mapa.
      if (existing && (existing.clanId !== clanId || isErasedRoute(existing))) { return { rejected: { key, reason: "not_in_map" } }; }
      if (!existing) {
        // Un alta sin permiso para crear se queda pendiente en el móvil (`stale` sin fila):
        // con `not_in_map` la quitaría, y no está en ningún otro sitio.
        if (!r.baseUpdatedAt && !canWrite) { return { rejected: { key, reason: "stale" } }; }
        // Con base conocida es la edición de una fila que ya se borró, no un alta.
        if (r.baseUpdatedAt || (r.deletedAt && !canDelete)) { return { rejected: { key, reason: "not_in_map" } }; }
        const created = await tx.route.create({
          data: { id: r.id, clanId, createdById: userId, notes: r.notes ?? null, status: r.status ?? "ACTIVE", deletedAt: r.deletedAt ? new Date(r.deletedAt) : null },
        });
        await logAudit(clanId, userId, "ROUTE_CREATE", created.id, { via: "sync" }, tx);
        return { applied: { key, server: routeRow(created) } };
      }
      // La nota o el estado valen si desde lo que vio el móvil solo han cambiado portales. Borrarla o
      // restaurarla, no: se llevaría portales que no ha visto.
      const moves = flips(r.deletedAt, existing.deletedAt);
      const current = !!r.baseUpdatedAt && (sameInstant(existing.updatedAt, r.baseUpdatedAt)
        || (!moves && new Date(r.baseUpdatedAt) >= routeContentAt(existing) && new Date(r.baseUpdatedAt) < existing.updatedAt));
      if (!canWrite || (!canDelete && moves) || !current) {
        return { rejected: { key, reason: "stale", server: routeRow(existing) } };
      }
      // Una ruta fusionada en otra no se restaura: sus saltos siguen vivos en el destino.
      if (existing.deletedAt && r.deletedAt === null && await tx.routeHop.count({ where: { routeId: r.id, deletedAt: movedHopDeletedAt(existing.deletedAt) } })) {
        return { rejected: { key, reason: "stale", server: routeRow(existing) } };
      }
      // Borrar lo ya borrado conserva la fecha del primer borrado: por ella se sabe qué
      // saltos cayeron con la ruta.
      const nextDeleted = r.deletedAt === undefined || !canDelete ? undefined : r.deletedAt ? (existing.deletedAt ?? new Date(r.deletedAt)) : null;
      // La versión va también en la escritura: el borrado de una cuenta no espera al mapa.
      const [updated] = await tx.route.updateManyAndReturn({
        where: { id: r.id, updatedAt: existing.updatedAt },
        data: {
          notes: r.notes === undefined ? undefined : r.notes,
          status: r.status,
          disabledAt: r.status === "DISABLED" ? (existing.disabledAt ?? new Date()) : r.status === "ACTIVE" ? null : undefined,
          deletedAt: nextDeleted,
          ...ownChange(existing),
          version: { increment: 1 },
        },
      });
      if (!updated) {
        const winner = await tx.route.findUnique({ where: { id: r.id } });
        return { rejected: winner ? { key, reason: "stale", server: routeRow(winner) } : { key, reason: "not_in_map" } };
      }
      // Borrar/restaurar la ruta entera es un hecho de ruta: se propaga a los
      // saltos como hace la web (papelera por hop). Restaurar devuelve los
      // saltos que cayeron con la ruta (mismo instante), no los borrados aparte.
      if (nextDeleted !== undefined && !!nextDeleted !== !!existing.deletedAt) {
        const falling = { routeId: r.id, deletedAt: existing.deletedAt };
        await tx.$queryRaw`SELECT id FROM "RouteHop" WHERE "routeId" = ${r.id} FOR UPDATE`;
        const before = new Map((await tx.routeHop.findMany({ where: falling, select: { id: true, updatedAt: true } })).map((h) => [h.id, h.updatedAt]));
        for (const h of await tx.routeHop.updateManyAndReturn({ where: falling, data: { deletedAt: nextDeleted }, select: { id: true, updatedAt: true } })) {
          const was = before.get(h.id);
          if (was) cascaded.set(h.id, { before: was, after: h.updatedAt });
        }
      }
      // La nota queda apuntada a nombre de quien la escribe: al borrar su cuenta se busca por ahí.
      const moved = nextDeleted && !existing.deletedAt ? "ROUTE_DELETE" : nextDeleted === null && existing.deletedAt ? "ROUTE_HOPS_RESTORE" : null;
      if (moved) await logAudit(clanId, userId, moved, r.id, { via: "sync" }, tx);
      if (r.notes && r.notes !== existing.notes) await logAudit(clanId, userId, "ROUTE_UPDATE", r.id, { via: "sync", notes: r.notes }, tx);
      else if (!moved) touchedRoutes.add(r.id);
      return { applied: { key, server: routeRow(updated) } };
    };
    try {
      settle(await withMapLock(clanId, apply));
    } catch (e) {
      // El mismo id se ha creado a la vez en otro mapa: la ruta es de aquel.
      if (!isUniqueViolation(e)) throw e;
      rejected.push({ key, reason: "not_in_map" });
    }
  }

  // Primero los borrados: al cambiar un portal por otro, el que se quita deja sitio al nuevo.
  const full = async (tx: Tx, routeId: string) => await tx.routeHop.count({ where: { routeId, deletedAt: null } }) >= MAX_ROUTE_HOPS;
  for (const h of [...hopsByKey.values()].sort((a, b) => Number(!!b.deletedAt) - Number(!!a.deletedAt))) {
    const key: ChangeKey = { kind: "hop", routeId: h.routeId, fromZone: h.fromZone, toZone: h.toZone };
    settle(await withMapLock(clanId, async (tx): Promise<Outcome> => {
      const route = await tx.route.findUnique({ where: { id: h.routeId }, select: { clanId: true, deletedAt: true, createdBy: { select: { discordId: true } } } });
      // Un salto nuevo de una ruta que aún no ha llegado (va en la subida siguiente, o quien la
      // hizo ya no puede crear) espera con ella en el móvil.
      if (!route && !h.baseUpdatedAt) { return { rejected: { key, reason: "stale" } }; }
      if (!route || route.clanId !== clanId || isErasedRoute(route)) { return { rejected: { key, reason: "not_in_map" } }; }
      const natural = { routeId: h.routeId, fromZoneId: zoneId.get(h.fromZone)!, toZoneId: zoneId.get(h.toZone)! };
      const existing = await tx.routeHop.findUnique({
        where: { routeId_fromZoneId_toZoneId: natural },
        include: { fromZone: { select: { name: true } }, toZone: { select: { name: true } } },
      });
      const data = {
        order: h.order, portalSize: h.portalSize, expiresAt: new Date(h.expiresAt),
        status: h.status ?? "ACTIVE", statusNote: h.statusNote ?? null,
        // En una ruta de la papelera no hay saltos vivos: el que llegue cae con ella y
        // vuelve si se restaura.
        deletedAt: h.deletedAt ? new Date(h.deletedAt) : route.deletedAt,
      };
      if (!existing) {
        if (h.baseUpdatedAt || !canWrite || (h.deletedAt && !canDelete) || (!data.deletedAt && await full(tx, h.routeId))) { return { rejected: { key, reason: "stale", server: missingHop(h) } }; }
        const marked = data.status !== "ACTIVE" || !!data.statusNote;
        const createdHop = await tx.routeHop.create({ data: { ...natural, ...data, ...(marked ? { statusSetById: userId, statusSetAt: new Date() } : {}) }, include: { fromZone: { select: { name: true } }, toZone: { select: { name: true } } } });
        if (data.statusNote) await logHopNote(tx, createdHop.id, data.status, data.statusNote);
        touchedRoutes.add(h.routeId);
        return { applied: { key, server: hopRow(createdHop) } };
      }
      // Un portal borrado que llega vivo (sin `deletedAt`) es que lo han vuelto a añadir, y eso lo
      // puede hacer quien añade portales, como en la web. Con `deletedAt: null` se restaura.
      const readded = existing.deletedAt !== null && h.deletedAt === undefined && !route.deletedAt;
      const trashOnly = flips(h.deletedAt, existing.deletedAt) || (existing.deletedAt !== null && !readded);
      const own = cascaded.get(existing.id);
      const current = !!h.baseUpdatedAt && (sameInstant(existing.updatedAt, h.baseUpdatedAt)
        || (!!own && own.after.getTime() === existing.updatedAt.getTime() && sameInstant(own.before, h.baseUpdatedAt)));
      if (!canWrite || isMovedHop(existing.deletedAt, route.deletedAt) || (!canDelete && trashOnly) || !current) {
        return { rejected: { key, reason: "stale", server: hopRow(existing) } };
      }
      if (existing.deletedAt && !data.deletedAt && await full(tx, h.routeId)) { return { rejected: { key, reason: "stale", server: hopRow(existing) } }; }
      // El estado y su nota son de quien los tocó por última vez, aunque solo cambie el texto.
      const statusChanged = (h.status !== undefined && h.status !== existing.status) || data.statusNote !== existing.statusNote;
      const [updatedHop] = await tx.routeHop.updateManyAndReturn({
        where: { id: existing.id, updatedAt: existing.updatedAt },
        data: { ...data, statusSetById: statusChanged ? userId : undefined, statusSetAt: statusChanged ? new Date() : undefined },
      });
      if (!updatedHop) {
        const winner = await tx.routeHop.findUnique({ where: { routeId_fromZoneId_toZoneId: natural }, include: { fromZone: { select: { name: true } }, toZone: { select: { name: true } } } });
        return { rejected: { key, reason: "stale", server: winner ? hopRow(winner) : missingHop(h) } };
      }
      if (data.statusNote && data.statusNote !== existing.statusNote) await logHopNote(tx, existing.id, data.status, data.statusNote);
      touchedRoutes.add(h.routeId);
      return { applied: { key, server: hopRow({ ...updatedHop, fromZone: existing.fromZone, toZone: existing.toZone }) } };
    }));
  }

  for (const routeId of touchedRoutes) await logAudit(clanId, userId, "ROUTE_UPDATE", routeId, { via: "sync" });
  return { applied, rejected, serverTime: new Date().toISOString() };
}
