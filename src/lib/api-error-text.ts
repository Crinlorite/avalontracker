// Texto de un error para quien usa la app. La API responde en español; en los
// demás idiomas se traduce por su código (o su motivo, si lo trae).
type Translator = (key: string, vars?: Record<string, string | number>) => string;
type ErrorBody = { error?: { code?: string; message?: string; reason?: string; zone?: string } } | null | undefined;

export function apiErrorText(body: unknown, t: Translator, lang: string, fallbackKey = "toast.error"): string {
  const err = (body as ErrorBody)?.error;
  if (!err) return t(fallbackKey);
  if (lang === "es" && err.message) return err.message;
  if (err.zone) return t("apiError.UNKNOWN_ZONE", { zone: err.zone });
  const key = `apiError.${err.reason ?? err.code}`;
  const text = t(key);
  return text === key ? t(fallbackKey) : text;
}

// Lo que atrapa un catch: fetch lanza TypeError cuando no hay red.
export function thrownText(e: unknown, t: Translator, fallbackKey = "toast.error"): string {
  if (e instanceof TypeError) return t("toast.networkError");
  return e instanceof Error && e.message ? e.message : t(fallbackKey);
}
