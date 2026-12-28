// Pantallas del mapa: el rol propio sale del detalle del mapa, no de la lista de miembros
// (que se corta en 500), y Ajustes no borra el webhook si no se ha tocado el campo.
import { it, expect, vi, beforeEach } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const WEBHOOK = "https://discord.com/api/webhooks/123456789012345678/abc-DEF_123";
const s = vi.hoisted(() => ({ myRole: "CONTRIBUTOR" as string | null }));
vi.mock("next/navigation", () => ({ useParams: () => ({ clanId: "c1" }), useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/clan/c1" }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string) => k }) }));
vi.mock("swr", () => ({
  mutate: vi.fn(),
  default: (key: string | null) => {
    const data: Record<string, unknown> = {
      "/api/me": { id: "yo", isGuest: false },
      // Clan con más miembros de los que devuelve la lista: yo no salgo.
      "/api/clans/c1/members": [{ id: 1, userId: "otra", appRole: "ADMIN" }],
      "/api/clans/c1": { id: "c1", name: "Clan", kind: "DISCORD", myRole: s.myRole, discordWebhookUrl: WEBHOOK, anchorZone: null },
      "/api/clans/c1/trash": { now: "", events: [{ routeId: "r1", routeNotes: null, routeStatus: "ACTIVE", createdBy: "x", deletedAt: "2026-12-28T00:00:00Z", expiresAt: "2027-01-04T00:00:00Z", remainingMs: 1e8, hops: [] }] },
    };
    return { data: key ? data[key] : undefined, isLoading: false, mutate: vi.fn() };
  },
}));
vi.mock("@/components/layout/SidebarToggleContext", () => ({ HamburgerButton: () => null }));
vi.mock("@/components/clan/RoleMappingEditor", () => ({ RoleMappingEditor: () => null }));
vi.mock("@/components/graph/ClanGraph", () => ({ ClanGraph: () => null }));
beforeEach(() => { s.myRole = "CONTRIBUTOR"; });

const html = async (page: Promise<{ default: () => React.ReactNode }>) => renderToStaticMarkup(createElement((await page).default));

it("mapa y lista: quien puede crear ve el botón aunque no salga en la lista de miembros", async () => {
  expect(await html(import("@/app/(auth)/clan/[clanId]/page"))).toContain("clan.newRoute");
  expect(await html(import("@/app/(auth)/clan/[clanId]/list/page"))).toContain("routeForm.newTitle");
  s.myRole = "VIEWER";
  expect(await html(import("@/app/(auth)/clan/[clanId]/page"))).not.toContain("clan.newRoute");
});

it("papelera y ajustes usan el mismo rol", async () => {
  s.myRole = "EDITOR";
  expect(await html(import("@/app/(auth)/clan/[clanId]/trash/page"))).toContain("trash.recover");
  expect(await html(import("@/app/(auth)/clan/[clanId]/settings/page"))).toContain("settings.adminOnly");
  s.myRole = "ADMIN";
  expect(await html(import("@/app/(auth)/clan/[clanId]/settings/page"))).toContain("settings.webhook");
});

it("ajustes: guardar el webhook está apagado mientras no se cambia", async () => {
  s.myRole = "ADMIN";
  const page = await html(import("@/app/(auth)/clan/[clanId]/settings/page"));
  const section = page.slice(page.indexOf("settings.webhook"), page.indexOf("settings.test"));
  expect(section).toContain(WEBHOOK);
  expect(section).toMatch(/<button disabled=""[^>]*>common\.save/);
});

it("webhook: sin tocar o igual no hay cambio; vaciado se quita; otro se guarda", async () => {
  const { webhookChange } = await import("@/lib/webhook-url");
  expect(webhookChange(null, WEBHOOK)).toBeUndefined();
  expect(webhookChange(` ${WEBHOOK} `, WEBHOOK)).toBeUndefined();
  expect(webhookChange("", null)).toBeUndefined();
  expect(webhookChange("", WEBHOOK)).toBeNull();
  expect(webhookChange(`${WEBHOOK}x`, WEBHOOK)).toBe(`${WEBHOOK}x`);
});
