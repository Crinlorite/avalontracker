// Ejecutar una solicitud de borrado: borrar la cuenta y cerrar la solicitud en
// una sola transacción. Lo llama solo scripts/account-deletions.ts («run»), a
// mano y con confirmación.
import { Prisma, type PrismaClient } from "../../generated/prisma/client";
import { deleteAccount, restampAfterCommit, type DeletionResult, type DeletionSummary } from "./delete-account";

/** La solicitud no existe o no está pendiente: no se hace nada. */
export class NotPendingError extends Error {
  constructor() { super("La solicitud no existe o no está pendiente"); this.name = "NotPendingError"; }
}

export type RunResult = { status: "DONE" | "GONE"; summary: DeletionSummary | null; closedAt: Date };

/** Ejecuta una solicitud PENDING: borra la cuenta y la cierra en la misma transacción. */
export async function runDeletionRequest(prisma: PrismaClient, requestId: string, now: Date = new Date()): Promise<RunResult> {
  let deleted: DeletionResult | null = null;
  const out = await prisma.$transaction(async (tx): Promise<RunResult> => {
    // 1. Reclamar primero: dos ejecuciones a la vez, o una ejecución y una
    //    anulación, se ordenan por el bloqueo de la fila. Si algo lanza después,
    //    la transacción deshace también esto.
    const claimed = await tx.accountDeletionRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: { status: "DONE", closedAt: now, pendingKey: null },
    });
    if (claimed.count !== 1) throw new NotPendingError();
    const req = await tx.accountDeletionRequest.findUniqueOrThrow({ where: { id: requestId }, select: { userId: true } });

    // 2. La cuenta ya no existe: se cierra como GONE.
    const user = req.userId ? await tx.user.findUnique({ where: { id: req.userId }, select: { id: true } }) : null;
    if (!user) {
      await tx.accountDeletionRequest.update({
        where: { id: requestId }, data: { status: "GONE", summary: Prisma.DbNull, tokenHashes: Prisma.DbNull },
      });
      return { status: "GONE", summary: null, closedAt: now };
    }

    // 3. Huellas de TODOS sus dispositivos (también los revocados), borrado y resumen.
    const tokens = await tx.deviceToken.findMany({ where: { userId: user.id }, select: { tokenHash: true } });
    deleted = await deleteAccount(tx, user.id, now);
    await tx.accountDeletionRequest.update({
      where: { id: requestId },
      data: { summary: deleted.summary, tokenHashes: tokens.map((t) => t.tokenHash) },
    });
    return { status: "DONE", summary: deleted.summary, closedAt: now };
  }, { maxWait: 10_000, timeout: 120_000 });

  if (deleted) await restampAfterCommit(prisma, deleted);
  return out;
}
