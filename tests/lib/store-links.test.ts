// La portada, las zonas y las salidas llevan a las dos tiendas, en el idioma de la página.
import { it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PUBLIC_LANGS, publicT } from "@/i18n/public";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next-auth/react", () => ({ signIn: vi.fn() }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/i18n/LanguageSwitcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string) => k }) }));

const APPLE = "https://apps.apple.com/app/id6760334069";
const PLAY = "https://play.google.com/store/apps/details?id=com.crintechstudios.avalontracker";
const expectStores = (html: string) => { expect(html).toContain(`href="${APPLE}"`); expect(html).toContain(`href="${PLAY}"`); };

it.each(PUBLIC_LANGS)("%s: las páginas públicas enlazan las dos tiendas", async (lang) => {
  const { PublicShell } = await import("@/components/public/PublicShell");
  const html = renderToStaticMarkup(createElement(PublicShell, { lang, path: "/zones", children: null }));
  expectStores(html);
  expect(html).toContain(publicT(lang)("stores.lead"));
});

it("la portada también", async () => {
  const { LandingLoginDiscord } = await import("@/components/auth/LandingLoginDiscord");
  const html = renderToStaticMarkup(createElement(LandingLoginDiscord));
  expectStores(html);
  expect(html).toContain(publicT("es")("stores.lead"));
});
