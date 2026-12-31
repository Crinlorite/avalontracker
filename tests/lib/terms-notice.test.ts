// Aviso visible de los Términos nuevos (apartado 17: 15 días antes): texto aprobado, cuándo sale y dónde.
import { it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { translations, translate } from "@/i18n/translations";
import { termsNoticeVisible, TERMS_NOTICE, TERMS, parseTerms } from "@/lib/legal-terms";
import { PrivacyNoticeView, TermsNoticeView } from "@/components/legal/TermsNotice";
import { privacyNoticeVisible } from "@/lib/privacy-notice";
import { PRIVATE_AREA_PREFIXES, hasSidebar } from "@/lib/private-area";

it("el texto es el aprobado, en los dos idiomas", () => {
  expect(translate("es", "terms.notice", { date: "15/01/2027" })).toBe("Hemos actualizado los Términos: desde las apps se podrá dejar una propina voluntaria, que no desbloquea nada. Todo sigue siendo gratis. Rigen desde el 15/01/2027.");
  expect(translate("en", "terms.notice", { date: "2027-01-15" })).toBe("We have updated the Terms: from the apps you will be able to leave a voluntary tip, which unlocks nothing. Everything stays free. They apply from 2027-01-15.");
  expect(translations.es["terms.noticeLink"]).toBe("Ver los Términos"); expect(translations.en["terms.noticeLink"]).toBe("See the Terms");
});

it("sale hasta el día en que rigen (hora de Madrid) y después no", () => {
  const n = { effective: "2026-12-16" };
  expect(termsNoticeVisible(n, new Date("2026-12-01T10:00:00Z"))).toBe(true);
  expect(termsNoticeVisible(n, new Date("2026-12-15T22:59:00Z"))).toBe(true);   // 15-dic, 23:59 en Madrid
  expect(termsNoticeVisible(n, new Date("2026-12-15T23:00:00Z"))).toBe(false);  // 16-dic, 00:00 en Madrid: ya rigen
  expect(termsNoticeVisible(null, new Date("2026-12-01T10:00:00Z"))).toBe(false);
});

it("la fecha del aviso es la de «Vigentes desde» en los dos idiomas", () => {
  if (!TERMS_NOTICE) return; // sin aviso puesto no hay nada que comparar
  const [y, m, d] = TERMS_NOTICE.effective.split("-");
  expect(parseTerms(TERMS.es).effective).toBe(`Vigentes desde: ${d}/${m}/${y}`);
  expect(parseTerms(TERMS.en).effective).toBe(`Effective from: ${y}-${m}-${d}`);
});

it("la franja enlaza a los Términos, se puede cerrar y escribe la fecha según el idioma", () => {
  const es = renderToStaticMarkup(createElement(TermsNoticeView, { lang: "es", effective: "2026-12-16", onClose: () => {} }));
  expect(es).toContain("Rigen desde el 16/12/2026."); expect(es).toContain('href="/legal/terms"'); expect(es).toContain("Cerrar");
  const en = renderToStaticMarkup(createElement(TermsNoticeView, { lang: "en", effective: "2026-12-16", onClose: () => {} }));
  expect(en).toContain("They apply from 2026-12-16."); expect(en).toContain("Close");
});

it("va en el layout raíz, para todas las páginas", () => {
  const layout = readFileSync(join(__dirname, "../../src/app/layout.tsx"), "utf8");
  expect(layout).toContain("<TermsNotice />");
});

// En las páginas privadas el menú lateral es fijo y ocupa 256 px desde arriba del todo (md en adelante): sin hueco,
// tapaba la parte izquierda de la franja. Las rutas privadas son las carpetas de src/app/(auth).
it("en las páginas con menú lateral la franja deja su hueco a la izquierda", () => {
  const dirs = readdirSync(join(__dirname, "../../src/app/(auth)"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/${d.name}`);
  expect([...PRIVATE_AREA_PREFIXES].sort()).toEqual(dirs.sort());
  for (const p of ["/dashboard", "/profile", "/clan/abc", "/clan/abc/settings"]) expect(hasSidebar(p), p).toBe(true);
  for (const p of ["/", "/map", "/legal/terms", "/zones", "/clanes", "/dashboards", null]) expect(hasSidebar(p), String(p)).toBe(false);
  const withSidebar = renderToStaticMarkup(createElement(TermsNoticeView, { lang: "es", effective: "2026-12-16", onClose: () => {}, withSidebar: true }));
  expect(withSidebar).toContain("md:pl-[17rem]"); // los 256 px del menú y los 16 de siempre
  expect(renderToStaticMarkup(createElement(TermsNoticeView, { lang: "es", effective: "2026-12-16", onClose: () => {} }))).not.toContain("md:pl-[17rem]");
  const src = readFileSync(join(__dirname, "../../src/components/legal/TermsNotice.tsx"), "utf8").replace(/\s+/g, " ");
  expect(src).toContain("withSidebar={hasSidebar(pathname)}");
});

it("el aviso de la Política de privacidad: hasta su último día incluido, en los 11 idiomas y con enlace", () => {
  const n = { until: "2027-01-31" };
  expect(privacyNoticeVisible(n, new Date("2027-01-31T22:59:00Z"))).toBe(true);
  expect(privacyNoticeVisible(n, new Date("2027-01-31T23:00:00Z"))).toBe(false); // 1-feb, 00:00 en Madrid
  expect(privacyNoticeVisible(null, new Date("2027-01-01T00:00:00Z"))).toBe(false);
  for (const [lang, d] of Object.entries(translations)) for (const k of ["privacy.notice", "privacy.noticeLink", "shareLinks.who", "members.anonymous"]) expect(d[k], `${lang} ${k}`).toBeTruthy();
  const es = renderToStaticMarkup(createElement(PrivacyNoticeView, { lang: "es", onClose: () => {}, withSidebar: true }));
  expect(es).toContain('href="/legal/privacy"'); expect(es).toContain("Cerrar"); expect(es).toContain("md:pl-[17rem]");
});
