import { madridDay } from "@/lib/account-deletion/deadline";

// Aviso visible de un cambio importante de la Política de privacidad (lo promete su apartado «Cambios»).
// `updated` es la fecha de la versión nueva y `until`, el último día en que se enseña (AAAA-MM-DD); null sin aviso.
export const PRIVACY_NOTICE: { updated: string; until: string } | null = { updated: "2026-12-31", until: "2027-01-31" };

export function privacyNoticeVisible(n: { until: string } | null, now: Date): boolean {
  return !!n && madridDay(now) <= n.until;
}
