// Plazo del borrado de cuenta: 14 días naturales en hora de Madrid.
import { describe, it, expect } from "vitest";
import { deletionDeadline, madridDay, madridNoon, DELETION_DAYS } from "@/lib/account-deletion/deadline";

const deadline = (iso: string) => deletionDeadline(new Date(iso)).toISOString();

describe("plazo de 14 días (día natural, Europe/Madrid)", () => {
  it("son 14 días", () => { expect(DELETION_DAYS).toBe(14); });
  it("acaba en el último instante del día de Madrid, en invierno y en verano", () => {
    expect(deadline("2026-11-30T19:44:00Z")).toBe("2026-12-14T22:59:59.999Z"); // 30-nov 20:44 → 14-dic 23:59:59,999 (UTC+1)
    expect(deadline("2026-06-16T10:00:00Z")).toBe("2026-06-30T21:59:59.999Z"); // UTC+2
  });
  it("cuenta el día de Madrid, no el de UTC", () => {
    expect(deadline("2026-11-30T23:30:00Z")).toBe("2026-12-15T22:59:59.999Z"); // en Madrid ya es 1-dic
    expect(deadline("2026-11-30T22:59:59Z")).toBe("2026-12-14T22:59:59.999Z"); // 23:59:59 del 30-nov
  });
  it("con cambio de hora dentro del plazo", () => {
    expect(deadline("2026-10-20T12:00:00Z")).toBe("2026-11-03T22:59:59.999Z"); // de verano a invierno (25-oct-2026)
    expect(deadline("2027-03-20T12:00:00Z")).toBe("2027-04-03T21:59:59.999Z"); // de invierno a verano (28-mar-2027)
  });
  it("cruza mes y año", () => {
    expect(deadline("2026-12-25T12:00:00Z")).toBe("2027-01-08T22:59:59.999Z");
    expect(deadline("2027-02-20T12:00:00Z")).toBe("2027-03-06T22:59:59.999Z");
  });
  it("madridDay da la fecha de calendario de Madrid", () => {
    expect(madridDay(new Date("2026-12-14T22:59:59.999Z"))).toBe("2026-12-14");
    expect(madridDay(new Date("2026-12-14T23:00:00Z"))).toBe("2026-12-15");
  });
  it("madridNoon da las 12:00 de Madrid de un día de calendario, o null si no lo es", () => {
    expect(madridNoon("2026-11-27")?.toISOString()).toBe("2026-11-27T11:00:00.000Z"); // invierno, UTC+1
    expect(madridNoon("2026-06-16")?.toISOString()).toBe("2026-06-16T10:00:00.000Z"); // verano, UTC+2
    for (const bad of ["2026-02-30", "2026-13-01", "27/11/2026", "ayer", "", "2026-11-27\n"]) expect(madridNoon(bad), bad).toBeNull();
  });
});
