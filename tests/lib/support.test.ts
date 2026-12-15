import { describe, expect, it } from "vitest";
import { KOFI_URL } from "@/lib/support";
import { translate } from "@/i18n/translations";

describe("botón de apoyo (Ko-fi)", () => {
  it("apunta a una página de Ko-fi por https", () => {
    expect(KOFI_URL).toMatch(/^https:\/\/ko-fi\.com\/[A-Za-z0-9_]+$/);
  });

  it.each(["support.title", "support.kofi", "support.kofiDesc"])("tiene el texto %s en inglés y en castellano", (key) => {
    expect(translate("en", key)).not.toBe(key);
    expect(translate("es", key)).not.toBe(key);
    expect(translate("es", key)).not.toBe(translate("en", key));
  });
});
