import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";

export type Tx = Prisma.TransactionClient;

// Los cambios en las rutas de un mapa van de uno en uno: cada operación espera su turno,
// lee DENTRO de la transacción y escribe sobre lo que ha leído. Es un cerrojo consultivo
// de PostgreSQL por mapa que se suelta solo al terminar la transacción. Dentro de `fn` se
// usa siempre `tx` (con `prisma` haría falta otra conexión mientras se retiene esta).
export function withMapLock<T>(clanId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clanId}, 0))`;
    return fn(tx);
  }, { maxWait: 10_000, timeout: 20_000 });
}

// Espera a que se confirmen los cambios del mapa que ya estaban en marcha y devuelve un
// instante a partir del cual pedir los siguientes: la hora se toma ANTES de esperar, así
// todo lo que lleve una fecha anterior ya se puede leer. El milisegundo de menos cubre un
// cambio con la misma marca que esa hora.
export async function settledCursor(clanId: string): Promise<Date> {
  const at = new Date(Date.now() - 1);
  await prisma.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${clanId}, 0))`;
  return at;
}
