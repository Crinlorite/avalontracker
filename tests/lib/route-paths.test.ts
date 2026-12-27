import { describe, expect, it } from "vitest";
import type { RouteView } from "@/hooks/useClanRoutes";
import { splitRouteIntoPaths } from "@/lib/routePaths";

// "A-B" = salto de A a B; el orden de la lista es el orden de la ruta.
function route(...edges: string[]): RouteView {
  const id = (z: string) => z.charCodeAt(0);
  return {
    id: "r1",
    hops: edges.map((e, i) => {
      const [from, to] = e.split("-");
      return { id: i + 1, order: i, fromZone: { id: id(from), name: from }, toZone: { id: id(to), name: to } };
    }),
  } as unknown as RouteView;
}
const rows = (r: RouteView) =>
  splitRouteIntoPaths(r).map((p) => p.hops.map((h) => `${h.fromZone.name}-${h.toZone.name}`).join(" "));

describe("splitRouteIntoPaths", () => {
  it("una ruta lineal es una sola fila", () => {
    expect(rows(route("A-B", "B-C", "C-D"))).toEqual(["A-B B-C C-D"]);
  });

  it("una bifurcación da una fila por hoja", () => {
    expect(rows(route("A-B", "B-C", "B-D"))).toEqual(["A-B B-C", "A-B B-D"]);
  });

  it("dos ramas que llegan a la misma zona no son un regreso", () => {
    expect(rows(route("A-B", "A-C", "B-D", "C-D"))).toEqual(["A-B B-D", "A-C C-D"]);
  });

  it("volver a una zona intermedia deja la ruta entera en una fila", () => {
    const r = route("A-B", "B-C", "C-B");
    expect(splitRouteIntoPaths(r)).toEqual([r]);
  });

  it("volver y seguir hacia otra zona también", () => {
    const r = route("A-B", "B-C", "C-B", "B-D");
    expect(splitRouteIntoPaths(r)).toEqual([r]);
  });

  it("volver al punto de partida también", () => {
    const r = route("A-B", "B-C", "C-A");
    expect(splitRouteIntoPaths(r)).toEqual([r]);
  });
});
