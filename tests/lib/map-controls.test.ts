// Controles del mapa y de la lista: lo que se ve es lo que se guarda.
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string) => k }) }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("swr", () => ({ mutate: vi.fn(), default: () => ({ data: undefined, isLoading: false }) }));

// Sin navegador: se apuntan los elementos que se pintan para poder llamar a sus manejadores.
type Props = Record<string, unknown> & { children?: ReactNode };
const drawn = vi.hoisted(() => ({ list: [] as { type: unknown; props: Record<string, unknown> }[] }));
const spy = vi.hoisted(() => (m: Record<string, unknown>) => {
  const wrap = (f: unknown) => (typeof f !== "function" ? f : (type: unknown, props: Record<string, unknown>, ...rest: unknown[]) => { drawn.list.push({ type, props }); return f(type, props, ...rest); });
  return { ...m, jsx: wrap(m.jsx), jsxs: wrap(m.jsxs), jsxDEV: wrap(m.jsxDEV) };
});
vi.mock("react/jsx-runtime", async (orig) => spy(await orig()));
vi.mock("react/jsx-dev-runtime", async (orig) => spy(await orig()));
const find = (type: string, match: (p: Props) => boolean = () => true) => drawn.list.find((e) => e.type === type && match(e.props as Props))!.props as Props;

beforeEach(() => { drawn.list = []; });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const NOW = new Date("2026-12-29T12:00:00Z");
const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();

it("el panel de una zona suma minutos a la hora que tenga el servidor, no a la que se ve", async () => {
  const { HopInlineToolbar } = await import("@/components/graph/HopInlineToolbar");
  const fetchMock = vi.fn(async () => new Response("{}")); vi.stubGlobal("fetch", fetchMock);
  renderToStaticMarkup(createElement(HopInlineToolbar, { clanId: "c1", routeId: "r1", hop: { id: 5, expiresAt: at(60), fromZone: { name: "A" }, toZone: { name: "B" } } as never, myRole: "EDITOR" }));
  (find("button", (p) => p.children === "+30m").onClick as () => void)();
  const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(init.body as string)).toEqual({ addMinutes: 30 });
});

it("elegir zona: lo que se escribe a mano también cuenta, no se guarda la sugerencia de antes", async () => {
  const { ZoneAutocomplete } = await import("@/components/zones/ZoneAutocomplete");
  const onChange = vi.fn();
  renderToStaticMarkup(createElement(ZoneAutocomplete, { value: "Casitos-Alieam", onChange }));
  (find("input").onChange as (e: unknown) => void)({ target: { value: "Casitos-Atinaum" } });
  expect(onChange).toHaveBeenLastCalledWith("Casitos-Atinaum");
});

it("próximo cierre: el primero que sigue abierto; ninguno si están todos cerrados", async () => {
  const { nextToClose } = await import("@/lib/time");
  const hop = (id: number, min: number, status = "ACTIVE") => ({ id, status, expiresAt: at(min) });
  expect(nextToClose([hop(1, 60), hop(2, -1), hop(3, 30), hop(4, 5, "COLLAPSED")], NOW.getTime())?.id).toBe(3);
  expect(nextToClose([hop(1, -5), hop(2, 0)], NOW.getTime())).toBeUndefined();
});
