"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/contexts/LanguageContext";
import { translate } from "@/i18n/translations";
import { TERMS_NOTICE, termsNoticeVisible } from "@/lib/legal-terms";
import { PRIVACY_NOTICE, privacyNoticeVisible } from "@/lib/privacy-notice";
import { madridNoon } from "@/lib/account-deletion/deadline";
import { formatMadridDate } from "@/lib/time";
import { hasSidebar } from "@/lib/private-area";

// Avisos visibles, arriba en todas las páginas: unos Términos nuevos, hasta el día en que rigen, y un cambio
// importante de la Política de privacidad, durante un mes. De uno en uno: al cerrar el primero sale el otro.
// Quien cierra un aviso no lo vuelve a ver en ese navegador.
const termsKey = (effective: string) => `terms-notice-${effective}`;
const privacyKey = (updated: string) => `privacy-notice-${updated}`;

function wasClosed(key: string): boolean {
  try { return window.localStorage.getItem(key) === "1"; } catch { return false; }
}
function rememberClosed(key: string) {
  try { window.localStorage.setItem(key, "1"); } catch { /* sin almacenamiento: solo para esta visita */ }
}
// Fuera del pintado: la fecha de hoy y el almacenamiento solo se leen en el navegador.
const showTerms = () => !!TERMS_NOTICE && termsNoticeVisible(TERMS_NOTICE, new Date()) && !wasClosed(termsKey(TERMS_NOTICE.effective));
const showPrivacy = () => !!PRIVACY_NOTICE && privacyNoticeVisible(PRIVACY_NOTICE, new Date()) && !wasClosed(privacyKey(PRIVACY_NOTICE.updated));
const subscribe = (cb: () => void) => { window.addEventListener("storage", cb); return () => window.removeEventListener("storage", cb); };

// Con menú lateral (páginas privadas, desde «md») deja su hueco a la izquierda: el menú es fijo y la taparía.
function NoticeBar({ lang, text, href, linkText, onClose, withSidebar }: { lang: string; text: string; href: string; linkText: string; onClose: () => void; withSidebar: boolean }) {
  return (
    <div role="status" className={`flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-900/50 bg-amber-950/40 px-4 py-2 text-sm text-amber-100${withSidebar ? " md:pl-[17rem]" : ""}`}>
      <span>{text}</span>
      <Link href={href} className="font-semibold underline underline-offset-2 hover:text-white">{linkText}</Link>
      <button type="button" onClick={onClose} aria-label={translate(lang, "common.close")} className="rounded px-2 py-0.5 text-amber-200 hover:bg-amber-900/40">
        {translate(lang, "common.close")}
      </button>
    </div>
  );
}

export function TermsNoticeView({ lang, effective, onClose, withSidebar = false }: { lang: string; effective: string; onClose: () => void; withSidebar?: boolean }) {
  const date = formatMadridDate(madridNoon(effective)?.toISOString() ?? effective, lang);
  return <NoticeBar lang={lang} text={translate(lang, "terms.notice", { date })} href="/legal/terms" linkText={translate(lang, "terms.noticeLink")} onClose={onClose} withSidebar={withSidebar} />;
}

export function PrivacyNoticeView({ lang, onClose, withSidebar = false }: { lang: string; onClose: () => void; withSidebar?: boolean }) {
  return <NoticeBar lang={lang} text={translate(lang, "privacy.notice")} href="/legal/privacy" linkText={translate(lang, "privacy.noticeLink")} onClose={onClose} withSidebar={withSidebar} />;
}

// Empieza oculta (en el servidor y al hidratar) y sale tras montar si toca:
// quien ya la cerró no la ve parpadear.
export function TermsNotice() {
  const { lang } = useLanguage();
  const pathname = usePathname();
  const terms = useSyncExternalStore(subscribe, showTerms, () => false);
  const privacy = useSyncExternalStore(subscribe, showPrivacy, () => false);
  const [closed, setClosed] = useState<string[]>([]);
  const close = (key: string) => { rememberClosed(key); setClosed((c) => [...c, key]); };
  if (TERMS_NOTICE && terms && !closed.includes(termsKey(TERMS_NOTICE.effective))) {
    const { effective } = TERMS_NOTICE;
    return <TermsNoticeView lang={lang} effective={effective} withSidebar={hasSidebar(pathname)} onClose={() => close(termsKey(effective))} />;
  }
  if (PRIVACY_NOTICE && privacy && !closed.includes(privacyKey(PRIVACY_NOTICE.updated))) {
    const { updated } = PRIVACY_NOTICE;
    return <PrivacyNoticeView lang={lang} withSidebar={hasSidebar(pathname)} onClose={() => close(privacyKey(updated))} />;
  }
  return null;
}
