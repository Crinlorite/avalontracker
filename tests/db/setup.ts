import { exec } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { promisify } from "node:util";
import { Client } from "pg";
import { startPglite } from "./pglite-server";

// Con TEST_PG_URL (un PostgreSQL local de usar y tirar) cada fichero crea su propia base
// ahí. PGlite atiende las transacciones de una en una y no hay esperas entre conexiones:
// las pruebas que las necesitan solo corren con un servidor de verdad (`realPostgres`).
export const realPostgres = Boolean(process.env.TEST_PG_URL);

// Un puerto que el sistema da por libre: los ficheros de prueba corren a la vez.
const freePort = () => new Promise<number>((ok, fail) => {
  const s = createServer().once("error", fail);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)); });
});

// Base vacía, sin esquema.
export async function startEmptyDb(): Promise<{ url: string; stop: () => Promise<void> }> {
  const admin = process.env.TEST_PG_URL;
  if (!admin) return startPglite(await freePort());
  const name = `avalon_test_${process.pid}_${Math.random().toString(36).slice(2, 10)}`;
  const run = async (sql: string) => {
    const c = new Client({ connectionString: admin });
    await c.connect();
    try { await c.query(sql); } finally { await c.end(); }
  };
  await run(`CREATE DATABASE "${name}"`);
  const url = new URL(admin);
  url.pathname = `/${name}`;
  return { url: url.toString(), stop: () => run(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`) };
}

// BD real en proceso para tests de integración: PGlite + `prisma db push`.
// Hay que llamarlo ANTES de importar nada que cree el cliente Prisma.
export async function startTestDb() {
  const db = await startEmptyDb();
  // Asíncrono: PGlite vive en este mismo proceso y tiene que poder responder.
  await promisify(exec)("npx prisma db push", { env: { ...process.env, DATABASE_URL: db.url } });
  process.env.DATABASE_URL = db.url;
  return db;
}
