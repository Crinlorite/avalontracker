// Lo que se abre encima se anuncia como ventana, con su título, y lo escondido no se recorre.
import { it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useDialog } from "@/hooks/useDialog";

const side = vi.hoisted(() => ({ open: false }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string) => k }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }), signOut: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ children }: { children: ReactNode }) => createElement("a", null, children) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/i18n/LanguageSwitcher", () => ({ LanguageSwitcher: () => null }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("swr", () => ({ mutate: vi.fn(), default: () => ({ data: undefined, isLoading: false }) }));
vi.mock("react", async (orig) => {
  const r = await orig<typeof import("react")>();
  return { ...r, useState: (v: unknown) => r.useState(v === false && side.open ? true : v) };
});

const at = new Date(Date.now() + 3600_000).toISOString();
const hop = { id: 5, order: 0, portalSize: 7, status: "ACTIVE", expiresAt: at, fromZone: { id: 1, name: "A" }, toZone: { id: 2, name: "B" } };
const route = { id: "r1", hops: [hop], status: "ACTIVE", createdBy: {} };
const none = () => {};

it.each([
  ["CreateRouteModal", { onCreated: none }],
  ["AppendHopModal", { route, onAdded: none }],
  ["EditHopTimeModal", { routeId: "r1", hop }],
  ["MergeRoutesModal", { targetRoute: route, candidateRoutes: [], onMerged: none }],
  ["MergeRoutesPicker", { routes: [route], onMerged: none }],
])("%s se anuncia como ventana con su título", async (name, props) => {
  const mod = await import(`../../src/components/routes/${name}.tsx`);
  const html = renderToStaticMarkup(createElement(mod[name], { clanId: "c1", onClose: none, ...props }));
  const id = /role="dialog"[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
  expect(id).toBeTruthy();
  expect(html).toContain('aria-modal="true"');
  expect(html).toMatch(new RegExp(`<h2[^>]*id="${id}"`));
});

it("Tab y Mayús+Tab se quedan en la ventana hasta que se cierra", () => {
  let ref!: ReturnType<typeof useDialog>["dialog"]["ref"];
  function Dialog() {
    ref = useDialog().dialog.ref;
    return null;
  }
  renderToStaticMarkup(createElement(Dialog));

  class Control {
    tabIndex = 0;
    disabled = false;
    matches(selector: string) { return selector === ":disabled" && this.disabled; }
    getClientRects() { return [{}]; }
    focus() { doc.activeElement = this; }
  }
  const opener = new Control(), first = new Control(), last = new Control(), send = new Control();
  const doc = Object.assign(new EventTarget(), { activeElement: opener });
  const box = Object.assign(new Control(), { querySelector: () => null, querySelectorAll: () => [first, last, send] });
  const tab = (shiftKey = false) => doc.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key: "Tab", shiftKey }));
  vi.stubGlobal("document", doc);
  vi.stubGlobal("HTMLElement", Control);
  vi.stubGlobal("getComputedStyle", () => ({ visibility: "visible" }));
  try {
    send.disabled = true;
    const close = ref(box as unknown as HTMLElement);
    expect(doc.activeElement).toBe(box);
    expect(tab(true)).toBe(false);
    expect(doc.activeElement).toBe(last);
    expect(tab()).toBe(false);
    expect(doc.activeElement).toBe(first);
    send.disabled = false;
    expect(tab(true)).toBe(false);
    expect(doc.activeElement).toBe(send);
    close?.();
    expect(doc.activeElement).toBe(opener);
    expect(tab()).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("el menú lateral escondido no se recorre con el teclado; abierto, sí", async () => {
  const { SidebarToggleProvider, HamburgerButton } = await import("@/components/layout/SidebarToggleContext");
  const { Sidebar } = await import("@/components/layout/Sidebar");
  const draw = () => renderToStaticMarkup(createElement(SidebarToggleProvider, null, createElement(HamburgerButton), createElement(Sidebar)));
  expect(draw()).toMatch(/<aside class="[^"]*\binvisible md:visible\b/);
  expect(draw()).toContain('aria-expanded="false"');
  side.open = true;
  expect(draw()).not.toMatch(/<aside class="[^"]*\binvisible\b/);
  expect(draw()).toContain('aria-expanded="true"');
  side.open = false;
});

it("los botones que son un dibujo tienen nombre", async () => {
  const { HopInlineToolbar } = await import("@/components/graph/HopInlineToolbar");
  const html = renderToStaticMarkup(createElement(HopInlineToolbar, { clanId: "c1", routeId: "r1", hop: hop as never, myRole: "ADMIN" }));
  expect(html).toContain('aria-label="common.delete: A → B"');
});
