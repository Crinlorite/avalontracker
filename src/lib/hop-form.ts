// Portales encadenados de un formulario: cada uno sale de donde acaba el anterior.
export function removeHopAt<T extends { fromZone: string; toZone: string }>(hops: T[], i: number): T[] {
  const next = hops.filter((_, idx) => idx !== i);
  if (i > 0 && next[i]) next[i] = { ...next[i], fromZone: next[i - 1].toZone };
  return next;
}
