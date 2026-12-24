import { describe, it, expect } from "vitest";
import { apiErrorText, thrownText } from "@/lib/api-error-text";
import { translate } from "@/i18n/translations";

const t = (lang: string) => (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars);
const body = (error: Record<string, unknown>) => ({ error });

describe("errores de la API en el idioma de quien los lee", () => {
  it("en español, el mensaje del servidor, que es más concreto", () => {
    expect(apiErrorText(body({ code: "NOT_FOUND", message: "Ruta no encontrada" }), t("es"), "es")).toBe("Ruta no encontrada");
  });
  it("en otro idioma, por código, y nunca el mensaje en español", () => {
    expect(apiErrorText(body({ code: "NOT_FOUND", message: "Ruta no encontrada" }), t("en"), "en")).toBe("It no longer exists. Reload the page.");
  });
  it("zona desconocida y webhook sin configurar dicen qué pasa", () => {
    expect(apiErrorText(body({ code: "VALIDATION_ERROR", message: "x", zone: "Casitos" }), t("en"), "en")).toBe("Unknown zone: Casitos");
    expect(apiErrorText(body({ code: "VALIDATION_ERROR", message: "x", reason: "NO_WEBHOOK" }), t("en"), "en")).toContain("no Discord webhook");
  });
  it("sin cuerpo o con un código sin texto, el aviso de esa pantalla", () => {
    expect(apiErrorText(null, t("en"), "en", "merge.error")).toBe("Could not merge the routes");
    expect(apiErrorText(body({ code: "INTERNAL", message: "Error interno" }), t("en"), "en", "merge.error")).toBe("Could not merge the routes");
  });
  it("sin red, lo dice", () => {
    expect(thrownText(new TypeError("Failed to fetch"), t("en"))).toBe("Network error");
    expect(thrownText(new Error("Unknown zone: X"), t("en"))).toBe("Unknown zone: X");
  });
});
