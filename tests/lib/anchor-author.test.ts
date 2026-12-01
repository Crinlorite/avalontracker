// De quién es el parte del ancla de un clan: lo usa el borrado de cuenta para vaciar solo el texto de quien se borra.
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { anchorAuditDetails } from "@/lib/anchor-audit";
import { anchorNotesAuthor } from "@/lib/account-deletion/anchor-author";

it("cambiar solo el nivel no cambia el texto, aunque el editor lo vuelva a mandar", () => {
  expect(anchorAuditDetails("SAFE", "gankers en la puerta", "gankers en la puerta", "gankers en la puerta"))
    .toEqual({ level: "SAFE", notesLength: 20, notesChanged: false });
  expect(anchorAuditDetails("SAFE", undefined, "viejo", "viejo")).toEqual({ level: "SAFE", notesLength: 0, notesChanged: false });
  expect(anchorAuditDetails(undefined, "nuevo", "viejo", "nuevo")).toEqual({ level: undefined, notesLength: 5, notesChanged: true });
  expect(anchorAuditDetails(null, null, "viejo", null)).toEqual({ level: null, notesLength: 0, notesChanged: true });
});

it("la ruta del ancla apunta si el texto cambió, comparando con el que había antes", () => {
  const src = readFileSync(join(__dirname, "../../src/app/api/clans/[clanId]/anchor-status/route.ts"), "utf8").replace(/\s+/g, " ");
  expect(src).toContain("anchorAuditDetails(parsed.data.level, parsed.data.notes, before?.anchorNotes ?? null, updated.anchorNotes)");
});

const L = (userId: string, details: Record<string, unknown> | null) => ({ userId, details });

it("con las líneas nuevas, el parte es de quien cambió el texto por última vez", () => {
  expect(anchorNotesAuthor([L("bea", { notesLength: 5, notesChanged: false }), L("ana", { notesLength: 5, notesChanged: true })], "abcde")).toBe("ana");
  expect(anchorNotesAuthor([L("ana", { notesLength: 5, notesChanged: false }), L("bea", { notesLength: 5, notesChanged: true })], "abcde")).toBe("bea");
});

it("con las líneas de antes, una racha con la longitud del texto de ahora es de quien escribió la más antigua", () => {
  expect(anchorNotesAuthor([L("bea", { notesLength: 5 }), L("ana", { notesLength: 5 }), L("carla", { notesLength: 9 })], "abcde")).toBe("ana");
  expect(anchorNotesAuthor([L("ana", { notesLength: 5 }), L("bea", { notesLength: 5 }), L("ana", { notesLength: 0 })], "abcde")).toBe("bea");
  expect(anchorNotesAuthor([L("ana", { notesLength: 5 })], "abcde")).toBe("ana");
});

it("las líneas nuevas que no cambiaron el texto llevan a las de antes", () => {
  expect(anchorNotesAuthor([L("ana", { notesLength: 5, notesChanged: false }), L("bea", { notesLength: 5 })], "abcde")).toBe("bea");
});

it("si la racha llega a una línea sin details (su cuenta ya se borró), el parte no es de nadie", () => {
  expect(anchorNotesAuthor([L("ana", { notesLength: 5 }), L("ghost", null)], "abcde")).toBeNull();
  expect(anchorNotesAuthor([L("ghost", null)], "abcde")).toBeNull();
  expect(anchorNotesAuthor([], "abcde")).toBeNull();
});
