// Peticiones del navegador para pedir y anular el borrado de la propia cuenta.
// El cuerpo solo lleva «confirm»: la cuenta la pone el servidor desde la sesión.
// Las dos mandan Content-Type JSON, que el servidor exige con sesión web.
export const DELETION_URL = "/api/v1/me/deletion-request";

export type DeletionInfo = { status: "none" } | { id: string; status: "pending"; requestedAt: string; deadline: string };
type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** «sent» con 200 o 201; «tooMany» con 429 (tope del día); «error» con cualquier otra cosa o sin red. */
export async function submitDeletionRequest(fetchFn: FetchFn = fetch): Promise<"sent" | "tooMany" | "error"> {
  try {
    const res = await fetchFn(DELETION_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
    if (res.status === 200 || res.status === 201) return "sent";
    return res.status === 429 ? "tooMany" : "error";
  } catch {
    return "error";
  }
}

/** «cancelled» con 204, o con 404 (ya no había nada que anular); «gone» con 401 (la cuenta ya se borró); «error» con lo demás o sin red. */
export async function cancelDeletionRequest(fetchFn: FetchFn = fetch): Promise<"cancelled" | "gone" | "error"> {
  try {
    const res = await fetchFn(DELETION_URL, { method: "DELETE", headers: { "Content-Type": "application/json" } });
    if (res.status === 204 || res.status === 404) return "cancelled";
    return res.status === 401 ? "gone" : "error";
  } catch {
    return "error";
  }
}
