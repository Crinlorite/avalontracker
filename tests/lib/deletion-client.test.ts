// Peticiones del navegador para pedir y anular el borrado: JSON y nada más que «confirm».
import { it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { submitDeletionRequest, cancelDeletionRequest, DELETION_URL } from "@/components/account/deletion-client";

it("pedir: POST con JSON y solo { confirm: true }", async () => {
  const f = vi.fn(async () => new Response("{}", { status: 201 }));
  expect(await submitDeletionRequest(f)).toBe("sent");
  expect(DELETION_URL).toBe("/api/v1/me/deletion-request");
  expect(f).toHaveBeenCalledWith(DELETION_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"confirm":true}' });
});

it("anular: DELETE con JSON; 204 y 404 cuentan como anulada", async () => {
  for (const status of [204, 404]) {
    const f = vi.fn(async () => new Response(null, { status }));
    expect(await cancelDeletionRequest(f)).toBe("cancelled");
    expect(f).toHaveBeenCalledWith(DELETION_URL, { method: "DELETE", headers: { "Content-Type": "application/json" } });
  }
});

it("un error del servidor o de red es un fallo; el 429 se distingue", async () => {
  expect(await submitDeletionRequest(vi.fn(async () => new Response("{}", { status: 403 })))).toBe("error");
  expect(await submitDeletionRequest(vi.fn(async () => { throw new Error("sin red"); }))).toBe("error");
  expect(await submitDeletionRequest(vi.fn(async () => new Response("{}", { status: 429 })))).toBe("tooMany");
  expect(await cancelDeletionRequest(vi.fn(async () => new Response("{}", { status: 500 })))).toBe("error");
  expect(await cancelDeletionRequest(vi.fn(async () => { throw new Error("sin red"); }))).toBe("error");
});

// Revisión de seguridad del 1-dic: con la cuenta ya borrada, anular no puede decir «Tu cuenta sigue como estaba».
it("anular con la cuenta ya borrada (401) no es «anulada»: es «borrada», y el aviso no saca ningún mensaje", async () => {
  expect(await cancelDeletionRequest(vi.fn(async () => new Response("{}", { status: 401 })))).toBe("gone");
  const src = readFileSync(join(__dirname, "../../src/components/account/DeletionBanner.tsx"), "utf8").replace(/\s+/g, " ");
  expect(src).toContain('if (r === "cancelled") { toast.success(t("deletion.cancelled")); onChanged(); }');
  expect(src).toContain('else if (r === "gone") onChanged();');
});
