// Sesión de una cuenta que ya no existe: se dice (si hubo borrado) y se cierra la sesión.
import { it, expect, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const signOut = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("next-auth/react", () => ({ signOut, useSession: () => ({ status: "authenticated" }) }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => createElement("a", { href }, children) }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ lang: "es", t: (k: string, v?: Record<string, string>) => (v ? `${k}:${JSON.stringify(v)}` : k) }) }));

it("con borrado registrado enseña el mensaje con la fecha de Madrid y un enlace al inicio", async () => {
  const { AccountGone } = await import("@/components/account/AccountGone");
  const html = renderToStaticMarkup(createElement(AccountGone, { deletedAt: "2026-12-03T09:00:00.000Z" }));
  expect(html).toContain("deletion.done:{&quot;date&quot;:&quot;03/12/2026&quot;}");
  expect(html).toContain('href="/"'); expect(html).toContain("deletion.goHome");
});

it("sin borrado registrado no enseña mensaje", async () => {
  const { AccountGone } = await import("@/components/account/AccountGone");
  expect(renderToStaticMarkup(createElement(AccountGone, { deletedAt: null }))).not.toContain("deletion.done");
});

it("cierra la sesión: con mensaje, sin salir de la página; sin mensaje, de vuelta al inicio", async () => {
  const { endDeadSession } = await import("@/components/account/AccountGone");
  await endDeadSession(true);
  expect(signOut).toHaveBeenLastCalledWith({ redirect: false });
  await endDeadSession(false);
  expect(signOut).toHaveBeenLastCalledWith({ callbackUrl: "/" });
});

// El marcado estático no ejecuta efectos: si el efecto se olvida, todo lo de arriba sigue en verde y el usuario
// entra en bucle (/ → /dashboard → «cuenta borrada»). Esta prueba fija el cableado; el recorrido en un navegador
// de verdad (Tarea 21, paso 4, y Tarea 23, paso 11) lo confirma.
it("el componente cierra la sesión dentro de un efecto", () => {
  const src = readFileSync(join(__dirname, "../../src/components/account/AccountGone.tsx"), "utf8").replace(/\s+/g, " ");
  expect(src).toMatch(/useEffect\(\(\) => \{[^}]*endDeadSession\(deletedAt !== null\)/);
});

// Al volver a abrir la web tras el borrado, el SessionProvider lee la sesión a la vez que se cierra, y Auth.js renueva
// la cookie en cada lectura: si esa lectura vuelve después del cierre, la cookie resucita (visto en un navegador de
// verdad el 1-dic, Tarea 21). Se cierra cuando la primera lectura ha terminado.
it("cierra la sesión cuando ya ha terminado la primera lectura de la sesión", () => {
  const src = readFileSync(join(__dirname, "../../src/components/account/AccountGone.tsx"), "utf8").replace(/\s+/g, " ");
  expect(src).toMatch(/const \{ status \} = useSession\(\)/);
  expect(src).toMatch(/useEffect\(\(\) => \{ if \(status !== "loading"\) void endDeadSession\(deletedAt !== null\); \}, \[deletedAt, status\]\)/);
});
