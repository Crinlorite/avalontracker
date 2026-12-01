// Perfil: sección «Borrar tu cuenta» con modal propio (nunca window.confirm).
import { it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const swr = vi.hoisted(() => ({ data: undefined as unknown }));
vi.mock("swr", () => ({ default: () => ({ data: swr.data, error: undefined, mutate: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => createElement("a", { href, ...rest }, children) }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string, v?: Record<string, string>) => (v ? `${k}:${JSON.stringify(v)}` : k) }) }));

const noop = () => {};

it("el modal de una cuenta de Discord nombra la cuenta, enlaza la política y tiene los dos botones", async () => {
  const { DeleteAccountModal } = await import("@/components/account/DeleteAccountModal");
  const html = renderToStaticMarkup(createElement(DeleteAccountModal, { isGuest: false, username: "ana_12", onClose: noop, onSent: noop }));
  expect(html).toContain('role="dialog"'); expect(html).toContain('aria-modal="true"');
  expect(html).toContain("deletion.title");
  expect(html).toContain("deletion.body.discord:{&quot;user&quot;:&quot;ana_12&quot;}");
  expect(html).toContain('href="/legal/privacy#borrar-cuenta"'); expect(html).toContain("deletion.learnMore");
  expect(html).toContain("deletion.confirm"); expect(html).toContain("common.cancel");
  expect(html).toContain("overflow-y-auto"); // el cuerpo se desplaza en pantallas pequeñas
});

it("el modal de un invitado usa su texto y no nombra ningún usuario", async () => {
  const { DeleteAccountModal } = await import("@/components/account/DeleteAccountModal");
  const html = renderToStaticMarkup(createElement(DeleteAccountModal, { isGuest: true, username: "Guest", onClose: noop, onSent: noop }));
  expect(html).toContain("deletion.body.guest"); expect(html).not.toContain("deletion.body.discord"); expect(html).not.toContain("Guest");
});

it("la sección enseña el botón si no hay solicitud, y el aviso con «anular» si la hay", async () => {
  const { DeleteAccountSection } = await import("@/components/account/DeleteAccountSection");
  swr.data = { status: "none" };
  const idle = renderToStaticMarkup(createElement(DeleteAccountSection, { isGuest: false, username: "ana_12" }));
  expect(idle).toContain("deletion.sectionTitle"); expect(idle).toContain("deletion.button"); expect(idle).not.toContain("deletion.pending");
  swr.data = { id: "c1", status: "pending", requestedAt: "2026-11-30T19:44:00.000Z", deadline: "2026-12-14T22:59:59.999Z" };
  const pending = renderToStaticMarkup(createElement(DeleteAccountSection, { isGuest: false, username: "ana_12" }));
  expect(pending).toContain("deletion.pending"); expect(pending).toContain("deletion.cancel"); expect(pending).not.toContain("deletion.button");
});

it("nada de esto usa window.confirm, y el Perfil monta la sección", () => {
  for (const f of ["DeleteAccountSection.tsx", "DeleteAccountModal.tsx", "DeletionBanner.tsx"]) {
    expect(readFileSync(join(__dirname, "../../src/components/account", f), "utf8")).not.toMatch(/\bconfirm\(/);
  }
  expect(readFileSync(join(__dirname, "../../src/app/(auth)/profile/page.tsx"), "utf8")).toContain("<DeleteAccountSection isGuest={me.isGuest} username={me.discordUsername} />");
});
