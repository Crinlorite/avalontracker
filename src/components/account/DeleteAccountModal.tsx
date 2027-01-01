"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";
import { showStickyError } from "@/components/account/sticky-error";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDialog } from "@/hooks/useDialog";
import { submitDeletionRequest } from "./deletion-client";

// Diálogo propio para pedir el borrado de la cuenta (nunca window.confirm).
// Pedir no borra nada: crea la solicitud, que se ejecuta a mano en 14 días como máximo.
export function DeleteAccountModal({ isGuest, username, onClose, onSent }: { isGuest: boolean; username: string; onClose: () => void; onSent: () => void }) {
  const { t } = useLanguage();
  const { titleId, dialog } = useDialog<HTMLDivElement>();
  const [sending, setSending] = useState(false);

  useEffect(() => {
    function onEsc(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onClose]);

  const confirm = async (e: React.MouseEvent<HTMLButtonElement>) => {
    const button = e.currentTarget;
    setSending(true);
    const r = await submitDeletionRequest();
    setSending(false);
    if (r === "sent") {
      toast.success(t("deletion.sent"));
      onSent();
      onClose();
    } else {
      // Deja accesible el aviso externo sin cerrar otro diálogo abierto tras pulsar Esc.
      if (button.isConnected) onClose();
      showStickyError(t(r === "tooMany" ? "deletion.tooMany" : "deletion.sendError"), t("common.close"));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4" onClick={onClose}>
      <div {...dialog} onClick={(e) => e.stopPropagation()}
        className="outline-none w-full max-w-md space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6">
        <h2 id={titleId} className="text-xl font-bold text-white">{t("deletion.title")}</h2>
        <p className="text-sm text-slate-300">{isGuest ? t("deletion.body.guest") : t("deletion.body.discord", { user: username })}</p>
        <Link href="/legal/privacy#borrar-cuenta" className="inline-block text-sm text-indigo-400 underline-offset-2 hover:underline">
          {t("deletion.learnMore")}
        </Link>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={sending} className="rounded-md border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-50">{t("common.cancel")}</button>
          <button type="button" onClick={confirm} disabled={sending} className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50">{t("deletion.confirm")}</button>
        </div>
      </div>
    </div>
  );
}
