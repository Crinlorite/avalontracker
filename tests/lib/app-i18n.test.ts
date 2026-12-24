// Textos de la app en los 11 idiomas del juego: completos, con los mismos
// {marcadores} y sin frases en inglés.
import { describe, it, expect } from "vitest";
import { translations } from "@/i18n/translations";
import { PUBLIC_LANGS } from "@/i18n/public";

const VARS = /\{[a-zA-Z]+\}/g;
const vars = (s: string) => [...(s.match(VARS) ?? [])].sort();
const en = translations.en;
const others = PUBLIC_LANGS.filter((l) => l !== "en");

describe("textos de la app", () => {
  it.each(others)("%s: conserva los marcadores y no deja claves vacías ni de más", (lang) => {
    const d = translations[lang];
    for (const k of Object.keys(en)) {
      expect(d[k]?.trim(), `${lang}:${k}`).toBeTruthy();
      expect(vars(d[k]), `${lang}:${k}`).toEqual(vars(en[k]));
    }
    expect(Object.keys(d).filter((k) => !(k in en)), lang).toEqual([]);
  });

  it.each(others)("%s: ninguna frase se queda en inglés", (lang) => {
    // Tres palabras o más, sin contar la firma del pie, que lleva nombres propios.
    const frases = Object.keys(en).filter((k) => k !== "footer.brand" && en[k].split(/\s+/).length >= 3);
    expect(frases.filter((k) => translations[lang][k] === en[k]), lang).toEqual([]);
  });

  it("el borrado de una cuenta de invitado no habla de mapas de clan", () => {
    // Un invitado no los tiene: ese párrafo es solo de las cuentas de Discord.
    const guild = { es: "clan", de: "Gilde", fr: "guilde", ru: "гильд", pl: "gildi", pt: "guilda", it: "gilda", zh: "公会", ja: "ギルド", ko: "길드" };
    for (const [lang, word] of Object.entries(guild)) {
      expect(translations[lang]["deletion.body.discord"], lang).toContain(word);
      expect(translations[lang]["deletion.body.guest"], lang).not.toContain(word);
    }
  });
});
