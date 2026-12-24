"use client";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";

// Pie de las páginas privadas, en el idioma elegido en la app.
export function AppFooter() {
  const { t } = useLanguage();
  const dot = <span aria-hidden className="text-slate-700">·</span>;
  return (
    <footer className="border-t border-slate-800/60 px-4 py-6 text-center text-xs text-slate-500">
      <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <Link href="/feedback" className="hover:text-slate-300">📝 {t("footer.feedback")}</Link>
        {dot}
        <a href="https://royalforge.app" target="_blank" rel="noopener noreferrer" className="hover:text-slate-300">
          🛡️ Royal Forge
        </a>
        {dot}
        <Link href="/legal/terms" className="hover:text-slate-300">{t("landing.footer.terms")}</Link>
        {dot}
        <Link href="/legal/aviso-legal" className="hover:text-slate-300">{t("landing.footer.legal")}</Link>
        {dot}
        <Link href="/legal/privacy" className="hover:text-slate-300">{t("landing.footer.privacy")}</Link>
      </nav>
      <p className="mt-3 text-base font-semibold text-slate-300">
        Avalon Tracker
        <span className="font-normal text-slate-500"> · by </span>
        <a
          href="https://crintech.pro"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-indigo-400 underline-offset-2 hover:underline"
        >
          Crintech Studios
        </a>
      </p>
      <p className="mt-2">{t("footer.trademark")}</p>
    </footer>
  );
}
