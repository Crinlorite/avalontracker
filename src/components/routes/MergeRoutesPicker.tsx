"use client";
import { useState } from "react";
import { MergeRoutesModal } from "./MergeRoutesModal";
import type { RouteView } from "@/hooks/useClanRoutes";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDialog } from "@/hooks/useDialog";

// Variante "desde cero" del MergeRoutesModal: elige primero la ruta destino,
// luego el modal normal de merge con candidatos filtrados. Útil en el grafo
// donde no hay una ruta preseleccionada.
export function MergeRoutesPicker({
  clanId,
  routes,
  onClose,
  onMerged,
}: {
  clanId: string;
  routes: RouteView[];
  onClose: () => void;
  onMerged: () => void;
}) {
  const [targetId, setTargetId] = useState<string>("");
  const { t } = useLanguage();
  const { titleId, dialog } = useDialog<HTMLDivElement>();
  const target = routes.find((r) => r.id === targetId) ?? null;

  function chainLabel(r: RouteView): string {
    const hops = [...r.hops].sort((a, b) => a.order - b.order);
    if (hops.length === 0) return t("merge.emptyChain");
    return [hops[0].fromZone.name, ...hops.map((h) => h.toZone.name)].join(" → ");
  }

  if (target) {
    return (
      <MergeRoutesModal
        clanId={clanId}
        targetRoute={target}
        candidateRoutes={routes.filter((r) => r.id !== target.id)}
        onClose={onClose}
        onMerged={onMerged}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto" onClick={onClose}>
      <div {...dialog}
        onClick={(e) => e.stopPropagation()}
        className="outline-none w-full max-w-lg my-8 space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6"
      >
        <div>
          <h2 id={titleId} className="text-xl font-bold text-white">{t("merge.title")}</h2>
          <p className="mt-1 text-xs text-slate-400">
            {t("merge.pickIntro")}
          </p>
        </div>

        <label className="block">
          <span className="text-xs uppercase text-slate-400">{t("merge.targetPick")}</span>
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="">{t("merge.choose")}</option>
            {routes.map((r) => (
              <option key={r.id} value={r.id}>
                {chainLabel(r)} {t("hop.count", { count: r.hops.length })}
              </option>
            ))}
          </select>
        </label>

        {routes.length < 2 && (
          <div className="rounded border border-yellow-800 bg-yellow-900/20 p-3 text-xs text-yellow-200">
            {t("merge.needTwo")}
          </div>
        )}

        <div className="flex justify-end border-t border-slate-800 pt-4">
          <button
            onClick={onClose}
            className="rounded border border-slate-700 px-4 py-2 text-sm text-slate-300"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
