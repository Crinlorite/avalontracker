import { publicT, type PublicLang } from "@/i18n/public";

export const APP_STORE_URL = "https://apps.apple.com/app/id6760334069";
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.crintechstudios.avalontracker";

// La app en las dos tiendas. Los nombres de las tiendas no se traducen.
export function StoreLinks({ lang, className = "" }: { lang: PublicLang; className?: string }) {
  const link = "rounded-lg border border-slate-600 px-3 py-1.5 font-semibold text-white hover:border-indigo-400 hover:bg-slate-800";
  return (
    <aside className={`flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm text-slate-300 ${className}`}>
      <span>{publicT(lang)("stores.lead")}</span>
      <span className="flex gap-2">
        <a href={APP_STORE_URL} target="_blank" rel="noopener" className={link}>App Store</a>
        <a href={PLAY_STORE_URL} target="_blank" rel="noopener" className={link}>Google Play</a>
      </span>
    </aside>
  );
}
