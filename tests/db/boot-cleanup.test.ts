// scripts/cleanup-routehop-duplicates.ts es lo primero que ejecuta el contenedor, antes de
// `prisma db push`: tiene que valer en una base recién creada y no borrar el portal bueno.
import { it, expect } from "vitest";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { Client } from "pg";
import { startEmptyDb } from "./setup";

const run = (cmd: string, url: string) => promisify(exec)(cmd, { env: { ...process.env, DATABASE_URL: url } });
const CLEANUP = "npx tsx scripts/cleanup-routehop-duplicates.ts";

it("base vacía: no falla y deja crear las tablas; con duplicados se queda el portal vivo", async () => {
  const db = await startEmptyDb();
  try {
    await run(CLEANUP, db.url);
    await run("npx prisma db push", db.url);
    await run(CLEANUP, db.url);

    const c = new Client({ connectionString: db.url }); await c.connect();
    await c.query(`DROP INDEX "RouteHop_routeId_fromZoneId_toZoneId_key"`);
    await c.query(`INSERT INTO "User" (id, "discordId", "discordUsername", email, "updatedAt") VALUES ('u','1','u','u@x.test', now())`);
    await c.query(`INSERT INTO "Clan" (id, name, "createdById", "updatedAt") VALUES ('c','c','u', now())`);
    await c.query(`INSERT INTO "Zone" (id, name, type, tier) VALUES (1,'A','AVALON',6),(2,'B','AVALON',6),(3,'C','AVALON',6),(4,'D','AVALON',6)`);
    await c.query(`INSERT INTO "Route" (id, "clanId", "createdById", "updatedAt") VALUES ('r','c','u', now())`);
    const hop = (id: number, to: number, deleted: string, updated: string) => c.query(
      `INSERT INTO "RouteHop" (id, "routeId", "order", "fromZoneId", "toZoneId", "portalSize", "expiresAt", "deletedAt", "updatedAt")
       VALUES (${id}, 'r', 0, 1, ${to}, 7, now(), ${deleted}, now() - interval '${updated}')`);
    await hop(1, 2, "now()", "0 hours"); await hop(2, 2, "NULL", "5 hours");          // el vivo es el segundo
    await hop(3, 3, "NULL", "5 hours"); await hop(4, 3, "NULL", "1 hour");            // dos vivos: el último cambiado
    await hop(5, 4, "NULL", "5 hours"); await hop(6, 4, "now()", "0 hours"); await hop(7, 4, "now()", "1 hour");
    await c.end();

    await run(CLEANUP, db.url);
    const after = new Client({ connectionString: db.url }); await after.connect();
    expect((await after.query(`SELECT id FROM "RouteHop" ORDER BY id`)).rows.map((r) => r.id)).toEqual([2, 4, 5]);
    await after.end();
  } finally { await db.stop(); }
}, 180_000);
