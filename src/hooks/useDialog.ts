"use client";
import { useEffect, useId, useRef } from "react";

// Lo que necesita una ventana para que un lector de pantalla la anuncie y el teclado siga dentro de ella:
// `dialog` va en el recuadro y `titleId` en su título. Si dentro no hay un campo con autoFocus, el foco va al
// recuadro (no a un campo: en el móvil saldría el teclado) y al cerrar vuelve a donde estaba.
export function useDialog<T extends HTMLElement>() {
  const titleId = useId();
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    const before = document.activeElement;
    if (!box || box.contains(before)) return;
    box.focus({ preventScroll: true });
    return () => { if (before instanceof HTMLElement) before.focus({ preventScroll: true }); };
  }, []);
  return { titleId, dialog: { ref, role: "dialog", "aria-modal": true, "aria-labelledby": titleId, tabIndex: -1 } as const };
}
