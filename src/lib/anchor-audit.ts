// Lo que apunta la auditoría al cambiar el parte del ancla de un clan.
// `notesChanged` dice si el texto guardado cambió de verdad: el editor de la web manda el texto también cuando solo
// se cambia el nivel, y sin esta marca quien solo cambia el color parecería el autor del texto. El borrado de cuenta
// la usa para saber de quién es el parte (src/lib/account-deletion/anchor-author.ts).
export function anchorAuditDetails<L>(level: L, notes: string | null | undefined, before: string | null, after: string | null) {
  return { level, notesLength: notes?.length ?? 0, notesChanged: notes !== undefined && after !== before };
}
