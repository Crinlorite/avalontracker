"use client";
import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from "react";
import { translate, SUPPORTED, type Lang } from "@/i18n/translations";
import { isRtl } from "@/i18n/languages";

export type { Lang };

const STORAGE_KEY = "avalon-lang";

type Ctx = {
  lang: Lang;
  t: (key: string, vars?: Record<string, string | number>) => string;
  setLanguage: (l: Lang) => void;
};

const LanguageContext = createContext<Ctx | null>(null);

// Con el almacenamiento bloqueado, el navegador lanza un error solo por tocarlo: sin idioma guardado.
function storedLang(): string | null {
  try { return window.localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

export function detectInitial(): Lang {
  if (typeof window === "undefined") return "en";
  const stored = storedLang();
  if (stored && SUPPORTED.includes(stored)) return stored;
  // Fallback al lenguaje del navegador. Probamos primero el código
  // completo (es-ES → es), luego algunos casos especiales (pt-BR → pt).
  const nav = navigator.language?.toLowerCase() ?? "";
  if (!nav) return "es";
  if (SUPPORTED.includes(nav)) return nav;
  const short = nav.split("-")[0];
  if (SUPPORTED.includes(short)) return short;
  // Default a EN si no detectamos nada — la mayor parte del mundo lo
  // entiende. Solo caemos a ES si el navegador lo dice explícitamente.
  if (nav.startsWith("es")) return "es";
  return "en";
}

export function LanguageProvider({ children, pageLang }: { children: ReactNode; pageLang?: Lang }) {
  // El servidor pinta en inglés (lo que ve Google y quien no tiene
  // preferencia) y el cliente se rectifica en el primer render. Las
  // páginas con idioma propio (/es/...) fijan `pageLang` y no se tocan.
  const [lang, setLang] = useState<Lang>(pageLang ?? "en");

  useEffect(() => {
    if (!pageLang) setLang(detectInitial());
  }, [pageLang]);

  // Aplica dir="rtl" al <html> cuando el idioma es RTL (árabe). Otros
  // idiomas resetean a "ltr". Así estilos que dependen de la dirección
  // (margin-left vs margin-right en flexbox) se resuelven solos.
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
  }, [lang]);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang],
  );

  const setLanguage = useCallback((l: Lang) => {
    if (!SUPPORTED.includes(l)) return; // ignorar códigos no soportados
    setLang(l);
    try { window.localStorage.setItem(STORAGE_KEY, l); } catch { /* sin almacenamiento: solo para esta visita */ }
  }, []);

  return (
    <LanguageContext.Provider value={{ lang, t, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): Ctx {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage debe usarse dentro de <LanguageProvider>");
  return ctx;
}
