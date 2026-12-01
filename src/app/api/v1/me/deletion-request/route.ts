// Solicitud de borrado de la propia cuenta. Pedir no borra nada: crea (o
// devuelve) la solicitud pendiente, que se ejecuta a mano más tarde. La cuenta
// sale SIEMPRE de la sesión o del token de dispositivo; el cuerpo solo trae
// «confirm: true».
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { apiRateLimit, getApiUser, type ApiUser } from "@/lib/api-auth";
import { apiError, internalError } from "@/lib/api-error";
import { isSameOriginJson } from "@/lib/same-origin";
import { clientIp, ipGroup } from "@/lib/client-ip";
import { createLimiter, consumeToken, refundToken } from "@/lib/rate-limit";
import {
  cancelPendingRequest, createDeletionRequest, getPendingRequest, hasPendingDeletion, NoAccountError, publicRequest,
} from "@/lib/account-deletion/requests";

const Body = z.object({ confirm: z.literal(true) }).strict();

// Pedir el borrado: 5 veces por hora y cuenta.
const requestLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: 5 });
// Invitados: como mucho 3 solicitudes CREADAS por día y red (IPv6 por /64), y 20
// entre todos. Crear un invitado no pide nada y cada solicitud se tramita a mano:
// sin estos topes, cualquiera llenaría la cola.
const guestNetLimiter = createLimiter({ windowMs: 24 * 60 * 60 * 1000, max: 3 });
const MAX_GUEST_CREATED_PER_DAY = 20;
// Cualquier cuenta: como mucho 3 solicitudes creadas por día, contadas en la tabla.
const MAX_CREATED_PER_DAY = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// El total de invitados se cuenta en la tabla (no se reinicia al desplegar). Contar y
// crear van en fila para que varias peticiones a la vez no se cuelen juntas.
let guestQueue: Promise<unknown> = Promise.resolve();
function inGuestQueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = guestQueue.then(fn, fn);
  guestQueue = run.catch(() => undefined);
  return run;
}

// Paso 1 y 2 de cada método: la cuenta y, con sesión web, el propio sitio.
async function caller(req: Request, mutates: boolean): Promise<{ me: ApiUser } | { res: NextResponse }> {
  const me = await getApiUser(req);
  if (!me) return { res: apiError("UNAUTHORIZED", 401, "Inicia sesión") };
  if (mutates && me.via === "session" && !isSameOriginJson(req)) return { res: apiError("FORBIDDEN", 403, "Petición no permitida") };
  const rl = apiRateLimit(me);
  if (rl) return { res: rl };
  return { me };
}

export async function POST(req: Request) {
  try {
    const c = await caller(req, true);
    if ("res" in c) return c.res;
    const { me } = c;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return apiError("VALIDATION_ERROR", 400, "Datos inválidos", { issues: parsed.error.issues });
    const r = consumeToken(requestLimiter, me.userId);
    if (!r.ok) return apiError("RATE_LIMITED", 429, "Demasiadas peticiones", { retryAfterMs: r.retryAfterMs });

    // Ver la solicitud que ya está pendiente no gasta ningún tope.
    const pending = await hasPendingDeletion(prisma, me.userId);
    if (!pending) {
      const today = await prisma.accountDeletionRequest.count({ where: { userId: me.userId, requestedAt: { gt: new Date(Date.now() - DAY_MS) } } });
      if (today >= MAX_CREATED_PER_DAY) return apiError("RATE_LIMITED", 429, "Demasiadas solicitudes hoy");
    }
    const user = await prisma.user.findUnique({ where: { id: me.userId }, select: { isGuest: true } });
    if (!user) return apiError("UNAUTHORIZED", 401, "Sesión inválida");
    const input = { userId: me.userId, via: me.via === "device" ? "app" as const : "web" as const, deviceId: me.deviceId };
    if (!user.isGuest || pending) {
      const { request, created } = await createDeletionRequest(prisma, input);
      return NextResponse.json(publicRequest(request), { status: created ? 201 : 200 });
    }

    // Invitado sin solicitud: el tope de la red se gasta ANTES de crear (si no, varias peticiones a la vez pasarían
    // todas la consulta) y se devuelve si al final no se crea nada.
    const net = ipGroup(clientIp(req));
    if (!consumeToken(guestNetLimiter, net).ok) return apiError("RATE_LIMITED", 429, "Demasiadas solicitudes desde esta red");
    let result: Awaited<ReturnType<typeof createDeletionRequest>> | null;
    try {
      result = await inGuestQueue(async () => {
        const since = new Date(Date.now() - DAY_MS);
        if (await prisma.accountDeletionRequest.count({ where: { isGuest: true, requestedAt: { gt: since } } }) >= MAX_GUEST_CREATED_PER_DAY) return null;
        return createDeletionRequest(prisma, input);
      });
    } catch (err) {
      refundToken(guestNetLimiter, net);
      throw err;
    }
    if (!result) { refundToken(guestNetLimiter, net); return apiError("RATE_LIMITED", 429, "Demasiadas solicitudes hoy"); }
    if (!result.created) refundToken(guestNetLimiter, net);
    return NextResponse.json(publicRequest(result.request), { status: result.created ? 201 : 200 });
  } catch (err) {
    if (err instanceof NoAccountError) return apiError("UNAUTHORIZED", 401, "Sesión inválida");
    return internalError(err);
  }
}

export async function GET(req: Request) {
  try {
    const c = await caller(req, false);
    if ("res" in c) return c.res;
    const exists = await prisma.user.findUnique({ where: { id: c.me.userId }, select: { id: true } });
    if (!exists) return apiError("UNAUTHORIZED", 401, "Sesión inválida");
    const r = await getPendingRequest(prisma, c.me.userId);
    return NextResponse.json(r ? publicRequest(r) : { status: "none" });
  } catch (err) {
    return internalError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const c = await caller(req, true);
    if ("res" in c) return c.res;
    // Con la cuenta ya borrada no hay nada que anular: 401, como al pedir y al consultar (un 404 se leería como «anulada»).
    const exists = await prisma.user.findUnique({ where: { id: c.me.userId }, select: { id: true } });
    if (!exists) return apiError("UNAUTHORIZED", 401, "Sesión inválida");
    if (await cancelPendingRequest(prisma, c.me.userId)) return new NextResponse(null, { status: 204 });
    return apiError("NOT_FOUND", 404, "No hay ninguna solicitud pendiente");
  } catch (err) {
    return internalError(err);
  }
}
