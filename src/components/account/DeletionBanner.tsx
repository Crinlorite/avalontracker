"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { showStickyError } from "@/components/account/sticky-error";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDeletionRequest } from "@/hooks/useDeletionRequest";
import { formatMadridDate } from "@/lib/time";
import { cancelDeletionRequest, type DeletionInfo } from "./deletion-client";

type Pending = Extract<DeletionInfo, { status: "pending" }>;

// Aviso de borrado solicitado: las dos fechas en hora de Madrid y el botón de anular.
export function DeletionNotice({ info, onChanged }: { info: Pending; onChanged: () => void }) {
  const { lang, t } = useLanguage();
  const cancel = async () => {
    const r = await cancelDeletionRequest();
    if (r === "cancelled") { toast.success(t("deletion.cancelled")); onChanged(); }
    // La cuenta ya se borró: sin mensaje; al volver a pedir el aviso recibe el 401 y la página pasa a «cuenta borrada».
    else if (r === "gone") onChanged();
    else showStickyError(t("deletion.sendError"), t("common.close"));
  };
  return (
    <div role="alert" className="rounded-xl border border-red-900/50 bg-red-950/30 p-4 text-sm text-red-200">
      <p>{t("deletion.pending", { requested: formatMadridDate(info.requestedAt, lang), deadline: formatMadridDate(info.deadline, lang) })}</p>
      <button type="button" onClick={cancel} className="mt-3 rounded bg-slate-800 px-3 py-2 font-semibold text-white hover:bg-slate-700">
        {t("deletion.cancel")}
      </button>
    </div>
  );
}

// Aviso fijo en las páginas privadas mientras haya una solicitud pendiente. En
// flujo normal (arriba ya hay una banda fija). Ante un 401 (la cuenta ya no
// existe) refresca la página para que el layout enseñe «cuenta borrada».
export function DeletionBanner() {
  const router = useRouter();
  const { info, error, mutate } = useDeletionRequest();
  useEffect(() => { if (error?.status === 401) router.refresh(); }, [error, router]);
  if (info?.status !== "pending") return null;
  return (
    <div className="mb-4">
      <DeletionNotice info={info} onChanged={() => mutate()} />
    </div>
  );
}
