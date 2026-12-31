// «A → B → C» con los saltos en su orden. Una rama empieza de nuevo («A → B → C · B → D»): C y D no están unidas.
export function chainTitle(hops: { fromZone: string; toZone: string }[]): string {
  return hops
    .map((h, i) => (i === 0 ? h.fromZone : h.fromZone === hops[i - 1].toZone ? "" : ` · ${h.fromZone}`) + ` → ${h.toZone}`)
    .join("");
}
