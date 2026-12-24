// Pie de las páginas privadas: en el idioma de quien lo lee.
import { describe, it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { AppFooter } from "@/components/layout/AppFooter";
import { publicDictionaries, PUBLIC_LANGS } from "@/i18n/public";
import { translations } from "@/i18n/translations";

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children) }));
const render = (lang: string) => renderToStaticMarkup(createElement(LanguageProvider, { pageLang: lang } as Parameters<typeof LanguageProvider>[0], createElement(AppFooter)));

describe("pie de la app", () => {
  it("en alemán, enlaces y aviso de marca en alemán", () => {
    const html = render("de");
    for (const text of ["Nutzungsbedingungen", "Impressum", "Datenschutz", "eine Marke der Sandbox Interactive GmbH"]) expect(html).toContain(text);
    expect(html).not.toContain("Términos");
  });
  it("un idioma sin traducir cae al inglés, no al español", () => {
    expect(render("ca")).toContain("is a trademark of Sandbox Interactive GmbH");
  });
  it("el aviso de marca es el mismo que en las páginas públicas", () => {
    for (const l of PUBLIC_LANGS) expect(translations[l]["footer.trademark"], l).toBe(publicDictionaries()[l]["footer.trademark"]);
  });
});
