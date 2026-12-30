// Teclado en las listas de sugerencias de zona.
import { it, expect } from "vitest";
import { suggestKey } from "@/lib/suggest-keys";

it("Escape cierra la lista y ahí se queda: el formulario que la contiene sigue abierto", () => {
  expect(suggestKey("Escape", { open: true, count: 3, index: 1 })).toEqual({ handled: true, open: false });
});

it("sin lista a la vista, Escape es del formulario", () => {
  expect(suggestKey("Escape", { open: false, count: 3, index: 0 })).toEqual({ handled: false });
  expect(suggestKey("Escape", { open: true, count: 0, index: 0 })).toEqual({ handled: false });
});

it("las flechas mueven la elegida sin salirse de la lista", () => {
  expect(suggestKey("ArrowDown", { open: true, count: 3, index: 0 })).toEqual({ handled: true, index: 1 });
  expect(suggestKey("ArrowDown", { open: true, count: 3, index: 2 })).toEqual({ handled: true, index: 2 });
  expect(suggestKey("ArrowUp", { open: true, count: 3, index: 0 })).toEqual({ handled: true, index: 0 });
});

it("Intro elige la marcada; sin lista, envía el formulario como siempre", () => {
  expect(suggestKey("Enter", { open: true, count: 3, index: 2 })).toEqual({ handled: true, open: false, pick: 2 });
  expect(suggestKey("Enter", { open: true, count: 2, index: 5 })).toEqual({ handled: true, open: false, pick: 1 });
  expect(suggestKey("Enter", { open: false, count: 3, index: 0 })).toEqual({ handled: false });
  expect(suggestKey("a", { open: true, count: 3, index: 0 })).toEqual({ handled: false });
});
