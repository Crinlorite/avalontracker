// Páginas privadas: las de src/app/(auth), con el menú lateral fijo a la izquierda (256 px desde «md»).
export const PRIVATE_AREA_PREFIXES = ["/clan", "/dashboard", "/profile"] as const;

export function hasSidebar(pathname: string | null): boolean {
  if (!pathname) return false;
  return PRIVATE_AREA_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
