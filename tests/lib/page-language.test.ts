// El idioma de la web: con el almacenamiento bloqueado la página sigue, y cada texto declara el suyo.
import { it, expect, vi, afterEach } from "vitest";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const ui = vi.hoisted(() => ({ lang: "ar" }));
vi.mock("next/navigation", () => ({ usePathname: () => "/legal/privacy" }));
afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock("@/contexts/LanguageContext"); vi.resetModules(); });

// El recuadro que envuelve toda la página.
const box = (el: ReactElement) => /<div[^>]*?dir="[a-z]+"/.exec(renderToStaticMarkup(el))?.[0];
const blocked = { get localStorage(): Storage { throw new DOMException("blocked", "SecurityError"); } };

it("si el navegador no deja leer lo guardado, vale el idioma del navegador", async () => {
  const { detectInitial } = await import("@/contexts/LanguageContext");
  vi.stubGlobal("window", blocked);
  vi.stubGlobal("navigator", { language: "de-DE" });
  expect(detectInitial()).toBe("de");
  vi.stubGlobal("window", { localStorage: { getItem: () => "ru" } });
  expect(detectInitial()).toBe("ru");
});

it("si no deja guardar, se puede cambiar de idioma igual", async () => {
  const { LanguageProvider, useLanguage } = await import("@/contexts/LanguageContext");
  let change!: (l: string) => void;
  const Grab = () => { change = useLanguage().setLanguage; return null; };
  renderToStaticMarkup(createElement(LanguageProvider, null, createElement(Grab)));
  vi.stubGlobal("window", blocked);
  expect(() => change("fr")).not.toThrow();
});

it.each([["ar", "en"], ["de", "en"], ["es", "es"]])("páginas legales con «%s» elegido: el texto se declara en «%s»", async (chosen, shown) => {
  ui.lang = chosen;
  vi.doMock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: ui.lang, t: (k: string) => k, setLanguage: () => {} }) }));
  const { default: LegalLayout } = await import("@/app/legal/layout");
  expect(box(createElement(LegalLayout, null, "x"))).toBe(`<div lang="${shown}" dir="ltr"`);
});

it("las páginas públicas declaran su idioma", async () => {
  const { PublicShell } = await import("@/components/public/PublicShell");
  expect(box(PublicShell({ lang: "ru", path: "/zones", children: "x" }))).toBe('<div lang="ru" dir="ltr"');
});
