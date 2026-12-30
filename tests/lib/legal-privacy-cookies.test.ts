// Las políticas de privacidad y de cookies tienen que contar lo que hace el código de verdad.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = (f: string) => readFileSync(join(__dirname, "../../src", f), "utf8");
const privacy = SRC("app/legal/privacy/page.tsx");
const cookies = SRC("app/legal/cookies/page.tsx");
// Cada página tiene su versión en español (function Spanish) y en inglés (function English).
const half = (s: string, lang: "es" | "en") => {
  const i = s.indexOf("function English");
  return lang === "es" ? s.slice(0, i) : s.slice(i);
};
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
      expect(p).toContain("mailto:avalon@crintech.pro");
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
      expect(c).toContain("terms-notice-"); expect(c).toMatch(lang === "es" ? /caduca a los 20\s+minutos/ : /expires after 20 minutes/);
      expect(c).not.toMatch(lang === "es" ? /única\s+preferencia/ : /single\s+preference/);
    });

    it(`${lang}: no dice que no hay otra forma de entrar (está el modo invitado)`, () => {
      expect(c).not.toMatch(lang === "es" ? /no hay login alternativo/ : /no alternative login/);
      expect(c).toMatch(lang === "es" ? /invitado/ : /guest/);
    });
  }
});
