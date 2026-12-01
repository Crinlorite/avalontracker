// Plazo del borrado de cuenta: 14 días naturales contados en hora de Madrid.
// Sin dependencias: Intl con la zona Europe/Madrid. Si Intl no conociera la
// zona lanzaría RangeError, y no se captura: mejor fallar que dar un plazo falso.

export const DELETION_DAYS = 14;

const TZ = "Europe/Madrid";
const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: TZ, hourCycle: "h23",
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Fecha de calendario de Madrid de ese instante, «AAAA-MM-DD». */
export function madridDay(at: Date): string {
  return DAY_FMT.format(at);
}

/** Desfase de Madrid respecto a UTC en ese instante, en milisegundos (+1 h en invierno, +2 h en verano). */
function madridOffsetMs(at: Date): number {
  const p: Record<string, number> = {};
  for (const part of PARTS_FMT.formatToParts(at)) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Instante en que el reloj de Madrid marca esa hora de ese día (a horas sin cambio de hora). */
function madridWallTime(y: number, m: number, d: number, h: number, min: number, s: number, ms: number): Date {
  const guess = Date.UTC(y, m - 1, d, h, min, s, ms);
  return new Date(guess - madridOffsetMs(new Date(guess)));
}

/** Último instante (23:59:59,999 de Madrid) del día natural que cae 14 días después del de la solicitud. */
export function deletionDeadline(requestedAt: Date): Date {
  const [y, m, d] = madridDay(requestedAt).split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1, d + DELETION_DAYS)); // Date.UTC absorbe el cambio de mes y de año
  return madridWallTime(target.getUTCFullYear(), target.getUTCMonth() + 1, target.getUTCDate(), 23, 59, 59, 999);
}

/** Las 12:00 de Madrid de un día de calendario «AAAA-MM-DD»; null si no lo es. */
export function madridNoon(day: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m || day.length !== 10) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return madridWallTime(y, mo, d, 12, 0, 0, 0);
}
