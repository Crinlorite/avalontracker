// Un portal por el que ya no se pasa no puede parecer abierto: ni en la lista, ni en la ruta compartida, ni en Discord.
import { it, expect, vi, afterEach } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string, p?: Record<string, unknown>) => (p?.time ? `${k} ${p.time}` : k) }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useParams: () => ({ clanId: "c1" }) }));
vi.mock("next-auth/react", () => ({ signIn: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock("swr", () => ({ mutate: vi.fn(), default: () => ({ data: undefined }) }));
afterEach(() => vi.unstubAllGlobals());

const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

async function shared(...hops: { min: number; status: string; statusNote?: string }[]) {
  const { ImportRoute } = await import("@/components/share/ImportRoute");
  return renderToStaticMarkup(createElement(ImportRoute, { code: "x", notes: null, unsupported: false, hops: hops.map((h) => ({ fromZone: "A", toZone: "B", portalSize: 7, expiresAt: at(h.min), status: h.status, statusNote: h.statusNote })) }));
}

it("ruta compartida: uno colapsado sale cerrado, sin tiempo", async () => {
  const html = await shared({ min: 40, status: "COLLAPSED" });
  expect(html).toContain("hop.collapsed");
  expect(html).not.toContain("import.expiresIn");
  expect(html).not.toContain("text-emerald");
});

it("ruta compartida: uno vigilado lo dice, con su nota y su tiempo", async () => {
  const html = await shared({ min: 40.5, status: "WATCHED", statusNote: "dos en la salida" });
  for (const s of ["👁", "hop.watched", "dos en la salida", "import.expiresIn 40m"]) expect(html).toContain(s);
});

it("ruta compartida: abierto y caducado, como hasta ahora", async () => {
  expect(await shared({ min: 40.5, status: "ACTIVE" })).toContain("import.expiresIn 40m");
  expect(await shared({ min: -2, status: "ACTIVE" })).toContain("import.expired");
  expect(await shared({ min: 40, status: "EXPIRED" })).toContain("import.expired");
});

type Edge = [from: string, to: string, min: number, status?: string];
const routeOf = (edges: Edge[]) => ({
  id: "r1", status: "ACTIVE", notes: null, createdBy: { discordUsername: "x" },
  hops: edges.map(([f, t, min, status = "ACTIVE"], i) => ({ id: i + 1, order: i, portalSize: 7, status, expiresAt: at(min), fromZone: { id: f.charCodeAt(0), name: f }, toZone: { id: t.charCodeAt(0), name: t } })),
});
async function list(...edges: Edge[]) {
  const { RouteListTable } = await import("@/components/routes/RouteListTable");
  return renderToStaticMarkup(createElement(RouteListTable, { routes: [routeOf(edges)] as never, myRole: null }));
}

it("lista: dice qué portal de la ruta se ha cerrado, por tiempo o a mano", async () => {
  expect(text(await list(["A", "B", 32], ["B", "C", 90], ["C", "D", -2]))).toContain("→ D 7p hop.collapsed");
  expect(text(await list(["A", "B", 32, "COLLAPSED"], ["B", "C", 90]))).toContain("A → B 7p hop.collapsed → C 7p");
  expect(await list(["A", "B", 32], ["B", "C", 90, "WATCHED"])).not.toContain("hop.collapsed");
});

it("lista: con una rama y un regreso no une zonas sin portal", async () => {
  const html = text(await list(["A", "B", 60], ["B", "C", 60], ["C", "B", 60], ["A", "D", 60]));
  expect(html).toContain("A → B 7p → C 7p → B 7p · A → D 7p");
});

async function discord(...edges: Edge[]) {
  const { sendRouteToDiscord } = await import("@/lib/discord");
  const post = vi.fn(async () => new Response(null, { status: 204 })); vi.stubGlobal("fetch", post);
  const hops = routeOf(edges).hops.map((h) => ({ ...h, fromZone: h.fromZone.name, toZone: h.toZone.name }));
  await sendRouteToDiscord("https://discord.com/api/webhooks/1/a", { hops, createdBy: "x", status: "ACTIVE" });
  return JSON.parse((post.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).embeds[0] as { title: string; fields: { value: string }[] };
}

it("Discord: colapsado sin hora, vigilado con su señal", async () => {
  const { fields } = await discord(["A", "B", 40, "COLLAPSED"], ["B", "C", 40, "WATCHED"], ["C", "D", 40]);
  expect(fields[0].value).toBe("❌ Portal: **7p**");
  expect(fields[1].value).toMatch(/^👁 Portal: \*\*7p\*\* \| Expira: <t:\d+:R>$/);
  expect(fields[2].value).toMatch(/^Portal: \*\*7p\*\* \| Expira: <t:\d+:R>$/);
});

it("Discord: el título no une zonas sin portal", async () => {
  expect((await discord(["A", "B", 60], ["B", "C", 60])).title).toBe("🗺️ A → B → C");
  expect((await discord(["A", "B", 60], ["B", "C", 60], ["B", "D", 60])).title).toBe("🗺️ A → B → C · B → D");
});

it("Discord: un título que no cabe se corta entre zonas (con más de 256 caracteres rechaza el mensaje entero)", async () => {
  const names = Array.from({ length: 14 }, (_, i) => `Casitos-Atinaum-${String(i).padStart(2, "0")}`);
  const { title, fields } = await discord(...names.slice(1).map((n, i): Edge => [names[i], n, 60]));
  expect(title.length).toBeLessThanOrEqual(256);
  expect(title).toMatch(/Casitos-Atinaum-\d\d → …$/);
  expect(fields.length).toBe(14);
});
