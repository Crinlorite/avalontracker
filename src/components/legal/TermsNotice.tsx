"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/contexts/LanguageContext";
import { translate } from "@/i18n/translations";
import { TERMS_NOTICE, termsNoticeVisible } from "@/lib/legal-terms";
import { madridNoon } from "@/lib/account-deletion/deadline";
import { formatMadridDate } from "@/lib/time";
import { hasSidebar } from "@/lib/private-area";

// Aviso visible de unos Términos nuevos, arriba en todas las páginas, hasta el
// día en que rigen. Quien lo cierra no lo vuelve a ver en ese navegador.
const storageKey = (effective: string) => `terms-notice-${effective}`;

function wasClosed(effective: string): boolean {
  try { return window.localStorage.getItem(storageKey(effective)) === "1"; } catch { return false; }
}
function rememberClosed(effective: string) {
  try { window.localStorage.setItem(storageKey(effective), "1"); } catch { /* sin almacenamiento: solo para esta visita */ }
}
// Fuera del pintado: la fecha de hoy y el almacenamiento solo se leen en el navegador.
const shouldShow = () => !!TERMS_NOTICE && termsNoticeVisible(TERMS_NOTICE, new Date()) && !wasClosed(TERMS_NOTICE.effective);
const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };

// Con menú lateral (páginas privadas, desde «md») deja su hueco a la izquierda: el menú es fijo y la taparía.
export function TermsNoticeView({ lang, effective, onClose, withSidebar = false }: { lang: string; effective: string; onClose: () => void; withSidebar?: boolean }) {
  const date = formatMadridDate(madridNoon(effective)?.toISOString() ?? effective, lang);
  return (
    <div role="status" className={`flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-900/50 bg-amber-950/40 px-4 py-2 text-sm text-amber-100${withSidebar ? " md:pl-[17rem]" : ""}`}>
      <span>{translate(lang, "terms.notice", { date })}</span>
      <Link href="/legal/terms" className="font-semibold underline underline-offset-2 hover:text-white">{translate(lang, "terms.noticeLink")}</Link>
      <button type="button" onClick={onClose} aria-label={translate(lang, "common.close")} className="rounded px-2 py-0.5 text-amber-200 hover:bg-amber-900/40">
        {translate(lang, "common.close")}
      </button>
    </div>
  );
}

// Empieza oculta (en el servidor y al hidratar) y sale tras montar si toca:
// quien ya la cerró no la ve parpadear.
export function TermsNotice() {
  const { lang } = useLanguage();
  const pathname = usePathname();
  const show = useSyncExternalStore(subscribe, shouldShow, () => false);
  const [closed, setClosed] = useState(false);
  if (!TERMS_NOTICE || !show || closed) return null;
  const effective = TERMS_NOTICE.effective;
  return <TermsNoticeView lang={lang} effective={effective} withSidebar={hasSidebar(pathname)} onClose={() => { rememberClosed(effective); setClosed(true); }} />;
}
