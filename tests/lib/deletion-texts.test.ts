// Textos del borrado de cuenta en la web: español aprobado; inglés con las mismas claves y marcadores.
import { describe, it, expect } from "vitest";
import { translations, translate } from "@/i18n/translations";

const keys = (lang: string) => Object.keys(translations[lang]).filter((k) => k.startsWith("deletion.")).sort();
const marks = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("textos del borrado de cuenta", () => {
  it("español e inglés tienen las mismas claves y los mismos marcadores", () => {
    expect(keys("es")).toEqual([
      "deletion.body.discord", "deletion.body.guest", "deletion.button", "deletion.cancel", "deletion.cancelled", "deletion.confirm", "deletion.done",
      "deletion.goHome", "deletion.learnMore", "deletion.mergeBlocked", "deletion.pending", "deletion.sectionTitle", "deletion.sendError", "deletion.sent", "deletion.title",
      "deletion.tooMany",
    ]);
    expect(keys("en")).toEqual(keys("es"));
    for (const k of keys("es")) expect(marks(translations.en[k]), k).toEqual(marks(translations.es[k]));
  });

  it("el español es el aprobado, carácter a carácter", () => {
    const es = translations.es;
    expect(es["deletion.button"]).toBe("Solicitar el borrado de mi cuenta");
    expect(es["deletion.title"]).toBe("¿Borrar tu cuenta de Avalon Tracker?");
    expect(es["deletion.learnMore"]).toBe("Qué se borra y qué no");
    expect(es["deletion.confirm"]).toBe("Solicitar el borrado");
    expect(es["deletion.sent"]).toBe("Solicitud enviada.");
    expect(es["deletion.sendError"]).toBe("No se ha podido enviar. Inténtalo de nuevo con conexión.");
    expect(es["deletion.tooMany"]).toBe("Hoy ya no se pueden enviar más solicitudes. Inténtalo de nuevo mañana."); // aprobado el 1-dic
    expect(translations.en["deletion.tooMany"]).toBe("No more requests can be sent today. Try again tomorrow.");
    expect(es["deletion.cancel"]).toBe("Anular la solicitud");
    expect(es["deletion.cancelled"]).toBe("Solicitud anulada. Tu cuenta sigue como estaba.");
    expect(translate("es", "deletion.pending", { requested: "30/11/2026", deadline: "14/12/2026" }))
      .toBe("Borrado de tu cuenta solicitado el 30/11/2026. Se hará como muy tarde el 14/12/2026. ¿No lo pediste tú? Anúlalo y revisa tus dispositivos.");
    expect(translate("es", "deletion.body.discord", { user: "ana_12" }))
      .toBe("Cuenta: @ana_12. Borraremos del servidor tu cuenta, tus mapas personales enteros (también para quien los use contigo), las rutas que añadiste a mapas de otros y tus móviles vinculados. En los mapas de clan, lo que quede se queda sin tu nombre. No se puede deshacer. Lo hacemos a mano en 14 días como máximo; hasta entonces la cuenta sigue funcionando y puedes anular la solicitud. Las rutas guardadas en tus móviles se quedan en ellos.");
    expect(es["deletion.body.guest"])
      .toBe("Cuenta de invitado de este navegador. Borraremos del servidor tu cuenta, tus mapas personales enteros (también para quien los use contigo), las rutas que añadiste a mapas de otros y tus móviles vinculados. No se puede deshacer. Lo hacemos a mano en 14 días como máximo; hasta entonces la cuenta sigue funcionando y puedes anular la solicitud. Las rutas guardadas en tus móviles se quedan en ellos.");
    expect(translate("es", "deletion.done", { date: "03/12/2026" }))
      .toBe("Tu cuenta de Avalon Tracker se borró el 03/12/2026. Si vuelves a entrar, empezarás con una cuenta nueva y vacía.");
  });

  it("las fechas se pintan en hora de Madrid: dd/mm/aaaa en español y aaaa-mm-dd en los demás idiomas (como en la app)", async () => {
    const { formatMadridDate } = await import("@/lib/time");
    expect(formatMadridDate("2026-12-14T22:59:59.999Z", "es")).toBe("14/12/2026");
    expect(formatMadridDate("2026-12-14T23:30:00.000Z", "es")).toBe("15/12/2026"); // en Madrid ya es el día siguiente
    expect(formatMadridDate("2026-06-30T21:59:59.999Z", "es")).toBe("30/06/2026");
    expect(formatMadridDate("2026-12-03T09:00:00.000Z", "es")).toBe("03/12/2026");
    for (const lang of ["en", "de", "eu", "ja"]) {
      expect(formatMadridDate("2026-12-03T09:00:00.000Z", lang), lang).toBe("2026-12-03"); // no se puede leer al revés
      expect(formatMadridDate("2026-12-14T23:30:00.000Z", lang), lang).toBe("2026-12-15");
      expect(formatMadridDate("2026-06-30T21:59:59.999Z", lang), lang).toBe("2026-06-30");
    }
    expect(formatMadridDate("no es una fecha", "es")).toBe("no es una fecha");
    expect(formatMadridDate("no es una fecha", "en")).toBe("no es una fecha");
  });
});
