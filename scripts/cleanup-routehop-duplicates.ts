// Borra duplicados de RouteHop antes de que `prisma db push` aplique
// el constraint @@unique([routeId, fromZoneId, toZoneId]). Sin esto,
// el push falla en la primera migración tras añadir el constraint si
// la BD live tiene cualquier histórico de duplicados (race conditions
// pre-fix, o data manual).
//
// Idempotente — si no hay duplicados, no hace nada. Seguro para correr
// en cada deploy (muy barato: el GROUP BY tarda <100ms en tablas
// pequeñas y la query DELETE solo toca rows duplicadas).
//
// Política de keep: el que está vivo antes que uno de la papelera y, entre
// iguales, el modificado más tarde (a igualdad, el de id más alto).
//
// En una instalación nueva todavía no hay tablas (las crea el `db push` que
// va después): no hay nada que limpiar.

// Path relativo (no alias `@/`) — tsx en standalone no resuelve los
// `paths` de tsconfig.json fuera del contexto de Next.js.
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("[cleanup-routehop-duplicates] DATABASE_URL no definida; abortando");
    process.exit(1);
  }
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  const [{ exists }] = await prisma.$queryRaw<Array<{ exists: boolean }>>`SELECT to_regclass('"RouteHop"') IS NOT NULL AS exists`;
  if (!exists) {
    console.log("[cleanup-routehop-duplicates] base sin tablas todavía, nada que limpiar");
    await prisma.$disconnect();
    return;
  }

  // Cuenta primero para log informativo. El COUNT es barato y nos da
  // una métrica visible para detectar si algo está creando duplicados
  // en producción.
  const dups = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count FROM (
      SELECT 1 FROM "RouteHop"
      GROUP BY "routeId", "fromZoneId", "toZoneId"
      HAVING COUNT(*) > 1
    ) sub
  `;
  const dupCount = Number(dups[0]?.count ?? 0n);
  if (dupCount === 0) {
    console.log("[cleanup-routehop-duplicates] sin duplicados, nada que limpiar");
    await prisma.$disconnect();
    return;
  }

  console.log(`[cleanup-routehop-duplicates] ${dupCount} edges con duplicados, limpiando…`);
  const deleted = await prisma.$executeRaw`
    DELETE FROM "RouteHop" WHERE id IN (
      SELECT id FROM (
        SELECT id, row_number() OVER (
          PARTITION BY "routeId", "fromZoneId", "toZoneId"
          ORDER BY ("deletedAt" IS NULL) DESC, "updatedAt" DESC, id DESC
        ) AS n FROM "RouteHop"
      ) ranked WHERE n > 1
    )
  `;
  console.log(`[cleanup-routehop-duplicates] ${deleted} filas duplicadas borradas`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("[cleanup-routehop-duplicates] fallo:", err);
  process.exit(1);
});
