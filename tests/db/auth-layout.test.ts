// Layout de las páginas privadas: una sesión cuya cuenta ya no existe no pinta la zona privada.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { startTestDb } from "./setup";

const session = vi.hoisted(() => ({ current: null as null | { user: { id?: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children) }));
vi.mock("@/components/layout/Sidebar", () => ({ Sidebar: () => createElement("nav", { "data-sidebar": "" }) }));
vi.mock("@/components/layout/AppFooter", () => ({ AppFooter: () => null }));
vi.mock("@/components/layout/VigilHealthBanner", () => ({ VigilHealthBanner: () => null }));
vi.mock("@/components/layout/SidebarToggleContext", () => ({ SidebarToggleProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/account/DeletionBanner", () => ({ DeletionBanner: () => createElement("div", { "data-deletion-banner": "" }) }));
vi.mock("@/components/account/AccountGone", () => ({ AccountGone: ({ deletedAt }: { deletedAt: string | null }) => createElement("div", { "data-account-gone": deletedAt ?? "sin-fecha" }) }));
process.env.AUTH_SECRET = "test-secret-for-auth-layout-0123456789ab";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let AuthLayout: typeof import("@/app/(auth)/layout").default;
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  AuthLayout = (await import("@/app/(auth)/layout")).default;
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

let seq = 0;
const user = () => prisma.user.create({ data: { discordId: String(BigInt("760000000000000000") + BigInt(++seq)), discordUsername: `u${seq}`, email: `u${seq}@x.test` } });
const render = async () => renderToStaticMarkup(await AuthLayout({ children: createElement("div", { "data-page": "" }) }));
const closed = (userId: string, status: string, closedAt: Date) =>
  prisma.accountDeletionRequest.create({ data: { userId, isGuest: false, via: "app", deadline: new Date(), status, closedAt } });
const gone = async () => { const u = await user(); await prisma.user.delete({ where: { id: u.id } }); return u.id; };
const PRIVATE = ["data-page", "data-sidebar", "data-deletion-banner"];

describe("layout de las páginas privadas", () => {
  it("sin sesión redirige al inicio", async () => {
    session.current = null;
    await expect(render()).rejects.toMatchObject({ digest: expect.stringMatching(/^NEXT_REDIRECT/) });
  });

  it("con una cuenta viva pinta la página, el menú y el aviso de borrado", async () => {
    session.current = { user: { id: (await user()).id } };
    const html = await render();
    for (const marker of PRIVATE) expect(html).toContain(marker);
    expect(html).not.toContain("data-account-gone");
  });

  it("con una cuenta borrada enseña «cuenta borrada» con la fecha del borrado y nada de la zona privada", async () => {
    const id = await gone();
    await closed(id, "CANCELLED", new Date("2026-11-20T10:00:00Z"));
    await closed(id, "DONE", new Date("2026-12-03T09:00:00Z"));
    session.current = { user: { id } };
    const html = await render();
    expect(html).toContain('data-account-gone="2026-12-03T09:00:00.000Z"');
    for (const marker of PRIVATE) expect(html).not.toContain(marker);
  });

  it("vale también una solicitud cerrada como GONE", async () => {
    const id = await gone();
    await closed(id, "GONE", new Date("2026-12-05T08:00:00Z"));
    session.current = { user: { id } };
    expect(await render()).toContain('data-account-gone="2026-12-05T08:00:00.000Z"');
  });

  it("con una cuenta que no existe y sin borrado registrado, cierra sin mensaje (también si la sesión no trae id)", async () => {
    session.current = { user: { id: await gone() } };
    expect(await render()).toContain('data-account-gone="sin-fecha"');
    session.current = { user: {} };
    const html = await render();
    expect(html).toContain('data-account-gone="sin-fecha"');
    for (const marker of PRIVATE) expect(html).not.toContain(marker);
  });
});
