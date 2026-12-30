// Qué hace una tecla en una lista de sugerencias. `handled` = la tecla ya ha hecho su trabajo:
// quien llama corta el evento para que no llegue al formulario ni a la ventana que la contiene
// (con Escape se cerraba también el formulario y se perdía lo escrito).
export type SuggestKeyResult = { handled: boolean; open?: boolean; index?: number; pick?: number };

export function suggestKey(key: string, s: { open: boolean; count: number; index: number }): SuggestKeyResult {
  if (!s.open || s.count === 0) return { handled: false };
  const last = s.count - 1;
  switch (key) {
    case "ArrowDown": return { handled: true, index: Math.min(last, s.index + 1) };
    case "ArrowUp": return { handled: true, index: Math.max(0, s.index - 1) };
    case "Enter": return { handled: true, open: false, pick: Math.min(last, s.index) };
    case "Escape": return { handled: true, open: false };
    default: return { handled: false };
  }
}
