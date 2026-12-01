// Peticiones con sesión web que cambian algo: tienen que venir del propio sitio
// (cabecera Origin) y declarar el cuerpo como JSON. Un formulario de otro sitio
// no puede mandar JSON sin una petición previa de CORS, y el Origin no se puede
// falsificar desde un navegador. Sin dependencias y sin fijar ningún dominio:
// el repo se autoaloja, así que el host propio sale de las cabeceras o de la
// configuración. Se compara el host (con su puerto), no el esquema: el TLS
// termina en el proxy.
export function isSameOriginJson(req: { headers: Pick<Headers, "get"> }): boolean {
  const type = req.headers.get("content-type")?.trim().toLowerCase() ?? "";
  if (!type.startsWith("application/json")) return false;
  const origin = hostOf(req.headers.get("origin"));
  if (!origin) return false;
  const own = [
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase(),
    req.headers.get("host")?.trim().toLowerCase(),
    hostOf(process.env.AUTH_URL),
    hostOf(process.env.NEXT_PUBLIC_APP_URL),
  ];
  return own.some((h) => !!h && h === origin);
}

function hostOf(url: string | null | undefined): string | null {
  if (!url || url === "null") return null;
  try {
    return new URL(url).host.toLowerCase() || null;
  } catch {
    return null;
  }
}
