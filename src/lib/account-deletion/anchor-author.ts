// De quién es el parte del ancla que hay ahora en un clan, a partir de sus líneas de auditoría ANCHOR_STATUS_UPDATE,
// de la más nueva a la más vieja. Si es de quien se borra, el borrado lo vacía; si no se puede saber, no se toca.
export type AnchorLine = { userId: string | null; details: unknown };

export function anchorNotesAuthor(lines: AnchorLine[], current: string): string | null {
  let candidate: string | null = null;
  for (const line of lines) {
    // Sin details (la cuenta que la escribió ya se borró): no se sabe de quién es el texto.
    if (!line.details || typeof line.details !== "object" || Array.isArray(line.details)) return null;
    const d = line.details as Record<string, unknown>;
    if (typeof d.notesChanged === "boolean") {
      // Líneas nuevas: la última que cambió el texto es la de su autor; las demás solo tocaron el nivel.
      if (d.notesChanged) return line.userId;
      continue;
    }
    // Líneas de antes de notesChanged: quien solo cambia el nivel vuelve a mandar el mismo texto, así que una racha
    // con la longitud del texto de ahora es de quien escribió la más antigua de la racha.
    if (d.notesLength !== current.length) break;
    candidate = line.userId;
  }
  return candidate;
}
