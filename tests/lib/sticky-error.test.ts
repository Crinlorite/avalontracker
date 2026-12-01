// Errores del borrado de cuenta: se quedan hasta que se cierran (lista de calidad de apps, C14: ningún aviso se
// cierra solo por tiempo). Lo que sale bien no lo necesita: queda a la vista en el aviso fijo.
import { it, expect, vi, beforeEach } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const hot = vi.hoisted(() => ({ error: vi.fn(), dismiss: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: { error: hot.error, dismiss: hot.dismiss, success: vi.fn() } }));

beforeEach(() => { hot.error.mockReset(); hot.dismiss.mockReset(); });

// Busca el primer <button> dentro de lo que pinta el aviso.
function findButton(node: ReactNode): ReactElement<{ onClick?: () => void }> | null {
  if (!isValidElement(node)) return Array.isArray(node) ? node.map(findButton).find(Boolean) ?? null : null;
  if (node.type === "button") return node as ReactElement<{ onClick?: () => void }>;
  return findButton((node.props as { children?: ReactNode }).children);
}

it("el error no se cierra solo y lleva un botón «Cerrar» que lo quita", async () => {
  const { showStickyError } = await import("@/components/account/sticky-error");
  showStickyError("Demasiadas solicitudes", "Cerrar");
  expect(hot.error).toHaveBeenCalledTimes(1);
  const [render, opts] = hot.error.mock.calls[0];
  expect(opts).toEqual({ duration: Infinity });
  const el = (render as (t: { id: string }) => ReactNode)({ id: "t1" });
  const html = renderToStaticMarkup(el as ReactElement);
  expect(html).toContain("Demasiadas solicitudes"); expect(html).toContain('type="button"'); expect(html).toContain(">Cerrar</button>");
  findButton(el)?.props.onClick?.();
  expect(hot.dismiss).toHaveBeenCalledWith("t1");
});

// Cableado: los errores de pedir, anular y entrar con Discord con una solicitud pendiente van por showStickyError,
// con «Cerrar» (common.close), y ninguno de esos ficheros los saca ya con toast.error, que se va a los 4 s.
const SRC = (f: string) => readFileSync(join(__dirname, "../../src", f), "utf8").replace(/\s+/g, " ");

it("pedir y anular sacan sus errores con showStickyError", () => {
  const modal = SRC("components/account/DeleteAccountModal.tsx");
  expect(modal).toContain('showStickyError(t(r === "tooMany" ? "deletion.tooMany" : "deletion.sendError"), t("common.close"))');
  const banner = SRC("components/account/DeletionBanner.tsx");
  expect(banner).toContain('showStickyError(t("deletion.sendError"), t("common.close"))');
  for (const s of [modal, banner]) expect(s).not.toContain("toast.error(");
});

it("«anula la solicitud antes de entrar con Discord» tampoco se va solo", () => {
  for (const f of ["components/link/LinkApp.tsx", "components/layout/Sidebar.tsx", "components/clan/ConvertToClan.tsx", "app/(auth)/dashboard/page.tsx"]) {
    const s = SRC(f);
    expect(s, f).toContain('showStickyError(t("deletion.mergeBlocked"), t("common.close"))');
    expect(s, f).not.toContain('toast.error(t("deletion.mergeBlocked"))');
  }
});
