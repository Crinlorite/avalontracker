// Las políticas de privacidad y de cookies tienen que contar lo que hace el código de verdad.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PRIVACY_NOTICE } from "@/lib/privacy-notice";

const SRC = (f: string) => readFileSync(join(__dirname, "../../src", f), "utf8");
const privacy = SRC("app/legal/privacy/page.tsx");
const cookies = SRC("app/legal/cookies/page.tsx");
// Cada página tiene su versión en español (function Spanish) y en inglés (function English).
const half = (s: string, lang: "es" | "en") => {
  const i = s.indexOf("function English");
  return lang === "es" ? s.slice(0, i) : s.slice(i);
};
const flat = (s: string) => s.replace(/<[^>]+>/g, "").replace(/\{" "\}/g, " ").replace(/&apos;/g, "'").replace(/\s+/g, " ");
const constant = (file: string, name: string) => {
  const m = SRC(file).match(new RegExp(`const ${name} = "([^"]+)"`));
  if (!m) throw new Error(`${name} no está en ${file}`);
  return m[1];
};

describe("política de privacidad", () => {
  for (const lang of ["es", "en"] as const) {
    const p = half(privacy, lang);

    it(`${lang}: el responsable es la persona, con su contacto, y el resto de datos remite al aviso legal`, () => {
      expect(p).toContain("Cristobal Ruiz Lorite");
      expect(p).toContain("mailto:privacidad@crintech.pro"); expect(p).toContain("mailto:avalon@crintech.pro");
      expect(p).toContain('href="/legal/aviso-legal"');
    });

    it(`${lang}: el NIF no se copia aquí (solo va en el aviso legal, protegido)`, () => {
      expect(p).not.toMatch(/NIF|NIF_DATA|Tax ID/);
    });

    it(`${lang}: cuenta el formulario de sugerencias y sus dos datos opcionales`, () => {
      expect(p).toContain('href="/feedback"');
      expect(p).toMatch(lang === "es" ? /correo[\s\S]*usuario de Discord/ : /email[\s\S]*Discord username/);
    });

    it(`${lang}: la retención incluye la papelera de 7 días`, () => {
      const ret = p.slice(p.indexOf(lang === "es" ? "⏳ Retención" : "⏳ Retention"), p.indexOf("⚖️"));
      expect(ret).toMatch(lang === "es" ? /7 días en la papelera/ : /trash for 7 days/);
    });

    it(`${lang}: enlaza a los términos del servicio`, () => {
      expect(p).toContain('href="/legal/terms"');
    });

    it(`${lang}: no dice que haya una sola cookie (la de cookies lista más)`, () => {
      expect(p).not.toMatch(lang === "es" ? /única\s+cookie/ : /single\s+technical\s+session\s+cookie/);
    });
  }
});

describe("política de privacidad: lo que faltaba contar", () => {
  const es = flat(half(privacy, "es")); const en = flat(half(privacy, "en"));
  const both = (a: RegExp, b: RegExp) => { expect(es).toMatch(a); expect(en).toMatch(b); };

  it("qué ve quien tiene un enlace, y que no ve la cuenta de Discord de los demás", () =>
    both(/solo con el nombre visible que cada uno eligió, no su cuenta de Discord/, /only with the display name each person chose, not their Discord account/));
  it("datos fuera de la UE, con los tres de Estados Unidos y Ko-fi", () =>
    both(/Discord, Cloudflare y Google son empresas de Estados Unidos.*Ko-fi es una empresa del Reino Unido/, /Discord, Cloudflare and Google are United States companies.*Ko-fi is a company in the United Kingdom/));
  it("el lector de QR de Google en Android", () => both(/hasta la versión 2\.0\.0, el lector de códigos QR usa ML Kit/, /up to version 2\.0\.0, the QR code reader uses Google's ML Kit/));
  it("derecho de limitación y menores de 14 años", () => { both(/Limitación/, /Restriction/); both(/menores de 14 años/, /children under 14/); });
  it("bases legales de sugerencias, propinas e IP", () => { both(/Sugerencias.*Propinas de Ko-fi.*Dirección IP/, /Feedback.*Ko-fi tips.*IP address/); });
  it("no promete lo que no hace: aviso en el dashboard, aceptar por seguir usando la web, desconectar con cerrar sesión", () => {
    expect(privacy).not.toMatch(/en el dashboard|in the dashboard|aceptas la nueva versión|constitutes acceptance|\(logout\)/);
    expect(SRC("app/feedback/page.tsx")).not.toMatch(/Te avisaremos|We'll notify you|We will email you/);
  });
  it("si anuncia los cambios importantes, el aviso puesto es de la versión publicada", () => {
    if (PRIVACY_NOTICE) expect(privacy).toContain(`UPDATED_ISO = "${PRIVACY_NOTICE.updated}"`);
  });
});

describe("política de cookies", () => {
  const keys = [
    constant("contexts/LanguageContext.tsx", "STORAGE_KEY"),
    constant("components/zones/ZonePrices.tsx", "STORAGE"),
    constant("hooks/useLayoutCache.ts", "STORAGE_PREFIX"),
  ];

  for (const lang of ["es", "en"] as const) {
    const c = half(cookies, lang);

    it(`${lang}: nombra todas las claves que la web guarda en localStorage`, () => {
      for (const k of keys) expect(c, k).toContain(k);
      expect(c).toContain("terms-notice-"); expect(c).toContain("privacy-notice-"); expect(c).toMatch(lang === "es" ? /caduca a los 20\s+minutos/ : /expires after 20 minutes/);
      expect(c).not.toMatch(lang === "es" ? /única\s+preferencia/ : /single\s+preference/);
    });

    it(`${lang}: nombra las cookies del sistema de acceso y no dice que solo salgan al entrar con Discord`, () => {
      for (const k of ["__Host-authjs.csrf-token", "__Secure-authjs.callback-url", "__Secure-authjs.pkce.code_verifier"]) expect(c, k).toContain(k);
      expect(flat(c)).toMatch(lang === "es" ? /al abrir la web, aunque no entres/ : /when you open the website, even if you do not sign in/);
    });

    it(`${lang}: no dice que no hay otra forma de entrar (está el modo invitado)`, () => {
      expect(c).not.toMatch(lang === "es" ? /no hay login alternativo/ : /no alternative login/);
      expect(c).toMatch(lang === "es" ? /invitado/ : /guest/);
    });
  }
});
