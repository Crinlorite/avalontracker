"use client";
import { useCallback, useId } from "react";

// Lo que necesita una ventana para que un lector de pantalla la anuncie y el teclado siga dentro de ella:
// `dialog` va en el recuadro y `titleId` en su título. Si dentro no hay un campo con data-autofocus, el foco va al
// recuadro (no a un campo: en el móvil saldría el teclado) y al cerrar vuelve a donde estaba.
export function useDialog<T extends HTMLElement>() {
  const titleId = useId();
  // El recuadro puede aparecer o cambiar de paso sin que se desmonte el componente.
  const ref = useCallback((box: T | null) => {
    if (!box) return;
    const before = document.activeElement;
    (box.querySelector<HTMLElement>("[data-autofocus]") ?? box).focus({ preventScroll: true });

    // Al quitar un salto o desactivar el botón de envío el foco puede quedar en el documento.
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
      const controls = Array.from(box.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]"))
        .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length && getComputedStyle(el).visibility === "visible");
      const first = controls[0] ?? box;
      const last = controls[controls.length - 1] ?? box;
      const active = document.activeElement;
      if (active instanceof HTMLElement && controls.includes(active) && active !== (e.shiftKey ? first : last)) return;
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    };
    document.addEventListener("keydown", onTab);
    return () => {
      document.removeEventListener("keydown", onTab);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  return { titleId, dialog: { ref, role: "dialog", "aria-modal": true, "aria-labelledby": titleId, tabIndex: -1 } as const };
}
