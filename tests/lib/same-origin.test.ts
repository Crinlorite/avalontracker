// Peticiones con sesión web que cambian algo: Origin del propio sitio y cuerpo JSON.
import { describe, it, expect, afterEach } from "vitest";
import { isSameOriginJson } from "@/lib/same-origin";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });
const json = { "content-type": "application/json" };
afterEach(() => { delete process.env.AUTH_URL; delete process.env.NEXT_PUBLIC_APP_URL; });

describe("Origin propio y JSON", () => {
  it("acepta el Origin del propio sitio, visto por x-forwarded-host o por host", () => {
    expect(isSameOriginJson(req({ ...json, origin: "https://avalontracker.app", "x-forwarded-host": "avalontracker.app", host: "interno:3000" }))).toBe(true);
    expect(isSameOriginJson(req({ ...json, origin: "http://localhost:3000", host: "localhost:3000" }))).toBe(true);
    expect(isSameOriginJson(req({ "content-type": "application/json; charset=utf-8", origin: "http://localhost:3000", host: "localhost:3000" }))).toBe(true);
  });
  it("acepta el Origin de AUTH_URL o NEXT_PUBLIC_APP_URL aunque el proxy no reenvíe el host", () => {
    process.env.AUTH_URL = "https://mapa.ejemplo.test";
    expect(isSameOriginJson(req({ ...json, origin: "https://mapa.ejemplo.test", host: "10.0.0.5:3000" }))).toBe(true);
    delete process.env.AUTH_URL; process.env.NEXT_PUBLIC_APP_URL = "https://mapa.ejemplo.test/";
    expect(isSameOriginJson(req({ ...json, origin: "https://mapa.ejemplo.test", host: "10.0.0.5:3000" }))).toBe(true);
  });
  it("rechaza otro sitio, otro puerto, Origin ausente, «null» o mal formado", () => {
    const base = { ...json, "x-forwarded-host": "avalontracker.app" };
    for (const origin of ["https://evil.example", "https://avalontracker.app:8443", "https://avalontracker.app.evil.example", "null", "no es una url"]) {
      expect(isSameOriginJson(req({ ...base, origin })), origin).toBe(false);
    }
    expect(isSameOriginJson(req(base))).toBe(false);
  });
  it("rechaza lo que no se declara como JSON", () => {
    const ok = { origin: "https://avalontracker.app", "x-forwarded-host": "avalontracker.app" };
    expect(isSameOriginJson(req(ok))).toBe(false);
    expect(isSameOriginJson(req({ ...ok, "content-type": "text/plain" }))).toBe(false);
    expect(isSameOriginJson(req({ ...ok, "content-type": "application/x-www-form-urlencoded" }))).toBe(false);
  });
});
