import { describe, it, expect } from "vitest";
import { removeHopAt } from "@/lib/hop-form";

const chain = (...z: string[]) => z.slice(1).map((toZone, i) => ({ fromZone: z[i], toZone, hours: i }));

describe("quitar un portal del formulario", () => {
  it("el siguiente pasa a salir de donde acaba el anterior y conserva lo demás", () => {
    expect(removeHopAt(chain("A", "B", "C", "D"), 1)).toEqual([{ fromZone: "A", toZone: "B", hours: 0 }, { fromZone: "B", toZone: "D", hours: 2 }]);
  });
  it("al quitar el primero, el nuevo primero conserva su origen; al quitar el último no cambia nada más", () => {
    expect(removeHopAt(chain("A", "B", "C"), 0)).toEqual([{ fromZone: "B", toZone: "C", hours: 1 }]);
    expect(removeHopAt(chain("A", "B", "C"), 1)).toEqual([{ fromZone: "A", toZone: "B", hours: 0 }]);
  });
});
