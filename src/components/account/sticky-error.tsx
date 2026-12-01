"use client";
import toast from "react-hot-toast";

// Errores del borrado de cuenta: se quedan hasta que se cierran con su botón (lista de calidad de apps, C14: ningún
// aviso se cierra solo por tiempo). Lo que sale bien no lo necesita: queda a la vista en el aviso fijo.
export function showStickyError(message: string, closeLabel: string): void {
  toast.error((tt) => (
    <span className="flex items-center gap-3">
      <span>{message}</span>
      <button type="button" onClick={() => toast.dismiss(tt.id)}
        className="shrink-0 rounded bg-slate-800 px-2 py-1 text-xs font-semibold text-white hover:bg-slate-700">
        {closeLabel}
      </button>
    </span>
  ), { duration: Infinity });
}
