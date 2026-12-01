// Aviso fijo de borrado solicitado en las páginas privadas.
import { it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const swr = vi.hoisted(() => ({ data: undefined as unknown, error: undefined as unknown }));
const ui = vi.hoisted(() => ({ lang: "es" }));
vi.mock("swr", () => ({ default: () => ({ data: swr.data, error: swr.error, mutate: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: ui.lang, t: (k: string, v?: Record<string, string>) => (v ? `${k}:${JSON.stringify(v)}` : k) }) }));

const render = async () => {
  const { DeletionBanner } = await import("@/components/account/DeletionBanner");
  return renderToStaticMarkup(createElement(DeletionBanner));
};

it("con una solicitud pendiente enseña las dos fechas de Madrid y el botón de anular", async () => {
  swr.data = { id: "c1", status: "pending", requestedAt: "2026-11-30T19:44:00.000Z", deadline: "2026-12-14T22:59:59.999Z" };
  const html = await render();
  expect(html).toContain("deletion.pending:{&quot;requested&quot;:&quot;30/11/2026&quot;,&quot;deadline&quot;:&quot;14/12/2026&quot;}");
  expect(html).toContain("deletion.cancel"); expect(html).toContain('role="alert"');
});

it("fuera del español las fechas van en aaaa-mm-dd", async () => {
  swr.data = { id: "c1", status: "pending", requestedAt: "2026-11-30T19:44:00.000Z", deadline: "2026-12-14T22:59:59.999Z" };
  ui.lang = "en";
  const html = await render();
  ui.lang = "es";
  expect(html).toContain("deletion.pending:{&quot;requested&quot;:&quot;2026-11-30&quot;,&quot;deadline&quot;:&quot;2026-12-14&quot;}");
});

it("sin solicitud, cargando o con error no pinta nada", async () => {
  for (const data of [{ status: "none" }, undefined]) { swr.data = data; expect(await render()).toBe(""); }
  swr.error = { status: 401 }; expect(await render()).toBe("");
  swr.error = undefined;
});

// El marcado estático no ejecuta efectos: esta prueba fija el cableado, como la que vigila window.confirm.
// Lo confirma de verdad el recorrido en un navegador (Tarea 21, paso 4, y Tarea 23, paso 11).
it("ante un 401 refresca la página dentro de un efecto, para que el layout enseñe «cuenta borrada»", () => {
  const src = readFileSync(join(__dirname, "../../src/components/account/DeletionBanner.tsx"), "utf8").replace(/\s+/g, " ");
  expect(src).toMatch(/useEffect\(\(\) => \{[^}]*401[^}]*router\.refresh\(\)/);
});
