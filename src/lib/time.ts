// Tope de lo que se puede sumar de una vez a un portal, el mismo que el de la ventana de tiempo.
export const MAX_ADD_MINUTES = 48 * 60;
// Botones rápidos para dar más tiempo a un portal (mapa y papelera).
export const QUICK_TIME_MINUTES = [30, 60, 120, 240] as const;

export function minutesLeft(expiresAt: Date | string): number {
  const target = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  return (target.getTime() - Date.now()) / 60_000;
}

// El portal que antes se cierra de los que siguen abiertos. `status` puede seguir en ACTIVE con
// la hora pasada: la ruta entera no caduca hasta que se cierran todos.
export function nextToClose<H extends { status: string; expiresAt: string }>(hops: H[], now = Date.now()): H | undefined {
  const closes = (h: H) => new Date(h.expiresAt).getTime();
  return hops.filter((h) => h.status === "ACTIVE" && closes(h) > now).sort((a, b) => closes(a) - closes(b))[0];
}

// Por este portal ya no se pasa: se marcó como cerrado o se le acabó el tiempo.
export function isShut(h: { status: string; expiresAt: string }, now = Date.now()): boolean {
  return h.status === "COLLAPSED" || h.status === "EXPIRED" || new Date(h.expiresAt).getTime() <= now;
}

export function colorForMinutes(m: number): string {
  if (m > 60) return "#22c55e";
  if (m > 30) return "#f97316";
  if (m > 0) return "#ef4444";
  return "#3b82f6";
}

export function formatCountdown(totalSeconds: number): string {
  if (totalSeconds <= 0) return "0:00";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = Math.floor(totalSeconds % 60);
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function secondsLeft(expiresAt: Date | string): number {
  const target = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  return Math.max(0, Math.floor((target.getTime() - Date.now()) / 1000));
}

// Fecha (día, mes y año) de un instante en hora de Madrid, para los plazos del
// borrado de cuenta: dd/mm/aaaa en español y aaaa-mm-dd en cualquier otro
// idioma (no se puede leer al revés), igual que en la app. Si `iso` no es una
// fecha, lo devuelve tal cual.
export function formatMadridDate(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "es" ? "es-ES" : "en-CA", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" });
}
