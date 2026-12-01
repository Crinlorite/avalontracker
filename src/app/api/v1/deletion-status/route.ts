// Confirmación de «cuenta borrada» para un móvil cuyo token ya no vale. Solo
// dice si la huella de ese token está entre las de una cuenta borrada (done),
// si el token está revocado (revoked) o si sigue valiendo (active). No valida
// el token como sesión ni devuelve ningún otro dato.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiError } from "@/lib/api-error";
import { clientIp } from "@/lib/client-ip";
import { createLimiter, consumeToken } from "@/lib/rate-limit";
import { hashDeviceToken, looksLikeDeviceToken } from "@/lib/device-tokens";

const limiter = createLimiter({ windowMs: 60_000, max: 30 });

export async function GET(req: Request) {
  const rl = consumeToken(limiter, clientIp(req));
  if (!rl.ok) return apiError("RATE_LIMITED", 429, "Demasiadas peticiones", { retryAfterMs: rl.retryAfterMs });
  const h = req.headers.get("authorization");
  const token = h && h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : null;
  if (!looksLikeDeviceToken(token)) return apiError("UNAUTHORIZED", 401, "Token no válido");
  const hash = hashDeviceToken(token);
  // Primero el borrado: al borrar la cuenta desaparecen sus dispositivos, pero
  // las huellas de todos (también los revocados antes) quedan en la solicitud.
  const done = await prisma.accountDeletionRequest.findFirst({
    where: { status: { in: ["DONE", "GONE"] }, tokenHashes: { array_contains: [hash] } },
    orderBy: { closedAt: "desc" }, select: { closedAt: true },
  });
  if (done?.closedAt) return NextResponse.json({ status: "done", doneAt: done.closedAt.toISOString() });
  const device = await prisma.deviceToken.findUnique({ where: { tokenHash: hash }, select: { revokedAt: true } });
  if (device) return NextResponse.json({ status: device.revokedAt ? "revoked" : "active" });
  return apiError("UNAUTHORIZED", 401, "Token no válido");
}
