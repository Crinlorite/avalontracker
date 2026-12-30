// El tiempo de un portal en el mapa: se llega con el teclado y dice de qué portal es y si está vigilado.
import { it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string) => k }) }));
vi.mock("@xyflow/react", () => ({
  BaseEdge: () => null, getStraightPath: () => ["", 0, 0],
  EdgeLabelRenderer: ({ children }: { children: React.ReactNode }) => children,
}));

const draw = async (status: string, readOnly = false) => {
  const { RouteEdge } = await import("@/components/graph/RouteEdge");
  const hop = { id: 5, order: 0, portalSize: 7, status, expiresAt: new Date(Date.now() + 25 * 60_000).toISOString(), fromZone: { name: "Lymhurst" }, toZone: { name: "Cases-Ugumlos" } };
  return renderToStaticMarkup(createElement(RouteEdge as never, { sourceX: 0, sourceY: 0, targetX: 1, targetY: 1, data: { hop, routeId: "r1", readOnly } } as never));
};

it("quien puede editar tiene un botón con el nombre del portal", async () => {
  const html = await draw("ACTIVE");
  expect(html).toMatch(/<button[^>]*type="button"/);
  expect(html).toMatch(/aria-label="editTime\.title: Lymhurst → Cases-Ugumlos, [^"]+7p"/);
});

it("quien solo mira no tiene botón, pero sí el nombre del portal", async () => {
  const html = await draw("ACTIVE", true);
  expect(html).not.toContain("<button");
  expect(html).toContain("Lymhurst → Cases-Ugumlos");
});

it("vigilado no se distingue solo por el color", async () => {
  expect(await draw("WATCHED")).toContain("👁");
  expect(await draw("WATCHED")).toContain("hop.watched");
  expect(await draw("ACTIVE")).not.toContain("👁");
});
