"use client";
import { useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDeletionRequest } from "@/hooks/useDeletionRequest";
import { DeletionNotice } from "./DeletionBanner";
import { DeleteAccountModal } from "./DeleteAccountModal";

// Perfil › «Borrar tu cuenta»: el botón para pedirlo o, si ya está pedido, el aviso con «Anular».
export function DeleteAccountSection({ isGuest, username }: { isGuest: boolean; username: string }) {
  const { t } = useLanguage();
  const { info, mutate } = useDeletionRequest();
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-xl border border-red-900/50 bg-red-950/30 p-6">
      <h2 className="mb-3 text-lg font-semibold text-red-200">{t("deletion.sectionTitle")}</h2>
      {info?.status === "pending" ? (
        <DeletionNotice info={info} onChanged={() => mutate()} />
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500">
          {t("deletion.button")}
        </button>
      )}
      {open && <DeleteAccountModal isGuest={isGuest} username={username} onClose={() => setOpen(false)} onSent={() => mutate()} />}
    </section>
  );
}
