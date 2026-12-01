// Altas de invitado: 5 por hora y red, con IPv6 agrupada por /64 (revisión de seguridad del 1-dic: por dirección
// exacta, un solo /64 daba invitados sin límite, y con ellos solicitudes de borrado sin límite).
import { it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startTestDb } from "./setup";

let db: Awaited<ReturnType<typeof startTestDb>>;
let prisma: typeof import("@/lib/prisma").prisma;
let route: typeof import("@/app/api/v1/guest/route");
beforeAll(async () => {
  db = await startTestDb();
  prisma = (await import("@/lib/prisma")).prisma;
  route = await import("@/app/api/v1/guest/route");
}, 120_000);
afterAll(async () => { await prisma?.$disconnect(); await db?.stop(); });

const post = (ip: string) => route.POST(new Request("http://t/api/v1/guest", {
  method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify({ deviceName: "Pixel" }),
}));

it("la app: 5 altas por hora desde un /64; la sexta, desde otra dirección del mismo /64, → 429; otro /64 sí", async () => {
  for (let i = 1; i <= 5; i++) expect((await post(`2a01:db8:9:9::${i}`)).status).toBe(201);
  expect((await post("2a01:db8:9:9:ffff::1")).status).toBe(429);
  expect((await post("2a01:db8:9:a::1")).status).toBe(201);
});

it("la web (invitado de NextAuth) también cuenta por red", () => {
  const src = readFileSync(join(__dirname, "../../src/lib/auth.ts"), "utf8");
  expect(src).toContain("consumeToken(guestLimiter, ipGroup(ip))");
});
