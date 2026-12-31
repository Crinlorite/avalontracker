"use client";
import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { mutate as globalMutate } from "swr";
import { ZoneAutocomplete } from "@/components/zones/ZoneAutocomplete";
import type { RouteView } from "@/hooks/useClanRoutes";
import { useLanguage } from "@/contexts/LanguageContext";
import { useDialog } from "@/hooks/useDialog";
import { apiErrorText, thrownText } from "@/lib/api-error-text";

type PortalSize = 7 | 20;

export function AppendHopModal({
  clanId, route, onClose, onAdded, defaultFromZone,
}: {
  clanId: string; route: RouteView; onClose: () => void; onAdded: () => void;
  defaultFromZone?: string;
}) {
  const { t, lang } = useLanguage();
  const { titleId, dialog } = useDialog<HTMLFormElement>();
  const sortedHops = [...route.hops].sort((a, b) => a.order - b.order);
  const lastHop = sortedHops[sortedHops.length - 1];
  // Todos los nodos del grafo de esta ruta (zonas visitadas).
  const graphNodes = new Set<string>();
  for (const h of sortedHops) {
    graphNodes.add(h.fromZone.name);
    graphNodes.add(h.toZone.name);
  }
  const suggestedFrom = defaultFromZone ?? lastHop?.toZone.name ?? "";

  const [fromZone, setFromZone] = useState(suggestedFrom);
  const [toZone, setToZone] = useState("");
  const [portalSize, setPortalSize] = useState<PortalSize>(7);
  const [hours, setHours] = useState(2);
  const [minutes, setMinutes] = useState(0);
  const [allowBrokenChain, setAllowBrokenChain] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // No cerramos al click fuera (perderías el form a medias). ESC sí cierra.
  useEffect(() => {
    function onEsc(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onClose]);

  function bumpTime(delta: number) {
    const total = Math.max(0, hours * 60 + minutes + delta);
    setHours(Math.floor(total / 60));
    setMinutes(total % 60);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fromZone.trim() || !toZone.trim()) return toast.error(t("routeForm.needZones"));
    if (hours === 0 && minutes === 0) return toast.error(t("routeForm.needTime"));

    setSubmitting(true);
    const expiresAt = new Date(Date.now() + (hours * 60 + minutes) * 60_000).toISOString();
    // Nueva regla: fromZone debe ser un nodo ya existente en el grafo (para
    // ramificar libremente). Solo es "broken" si NO está en el grafo.
    const brokenChain = lastHop && !graphNodes.has(fromZone.trim());

    if (brokenChain && !allowBrokenChain) {
      setSubmitting(false);
      return toast.error(t("routeForm.outsideError", { zone: fromZone.trim() }));
    }

    try {
      const res = await fetch(`/api/clans/${clanId}/routes/${route.id}/hops`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromZone: fromZone.trim(),
          toZone: toZone.trim(),
          portalSize,
          expiresAt,
          allowBrokenChain: brokenChain ? true : undefined,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(apiErrorText(j, t, lang, "routeForm.hopError"));
      }
      toast.success(t("routeForm.hopAdded"));
      globalMutate((k) => typeof k === "string" && k.startsWith(`/api/clans/${clanId}/routes`));
      onAdded();
    } catch (e: unknown) {
      toast.error(thrownText(e, t));
    } finally {
      setSubmitting(false);
    }
  }

  const brokenChainPreview =
    lastHop && fromZone.trim() && !graphNodes.has(fromZone.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 overflow-y-auto">
      <form {...dialog}
        onSubmit={submit}
        className="outline-none w-full max-w-lg my-8 space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6"
      >
        <div>
          <h2 id={titleId} className="text-xl font-bold text-white">{t("routeForm.addHop")}</h2>
          <p className="mt-1 text-xs text-slate-400">
            {t("routeForm.currentRoute")} {sortedHops.map((h, i) => (
              <span key={h.id}>
                {i === 0 && h.fromZone.name}
                <span className="text-slate-500"> → </span>
                <span className="text-white">{h.toZone.name}</span>
              </span>
            ))}
          </p>
          {lastHop && (
            <p className="mt-1 text-xs text-slate-500">
              {t("routeForm.branchHelp", { count: graphNodes.size })}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs text-slate-400">{t("routeForm.from")}</span>
            <ZoneAutocomplete label={t("routeForm.from")} value={fromZone} onChange={setFromZone} />
          </label>
          <label className="block">
            <span className="text-xs text-slate-400">{t("routeForm.to")}</span>
            <ZoneAutocomplete label={t("routeForm.to")} value={toZone} onChange={setToZone} />
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-xs text-slate-400">{t("routeForm.size")}</span>
            <select
              value={portalSize}
              onChange={(e) => setPortalSize(Number(e.target.value) as PortalSize)}
              className="mt-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              <option value={7}>7p</option>
              <option value={20}>20p</option>
            </select>
          </label>

          <label className="flex-1 min-w-[160px]">
            <span className="text-xs text-slate-400">{t("routeForm.duration")}</span>
            <div className="mt-1 flex items-center gap-1">
              {/* Inputs sin spinners up/down — input crudo en horas/minutos. */}
              <input
                type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`${t("routeForm.duration")} (h)`} value={hours}
                onChange={(e) => setHours(Math.max(0, Math.min(24, Number(e.target.value.replace(/\D/g, "")) || 0)))}
                className="w-14 rounded border border-slate-700 bg-slate-950 px-2 py-2 text-white"
              /> h
              <input
                type="text" inputMode="numeric" pattern="[0-9]*" aria-label={`${t("routeForm.duration")} (min)`} value={minutes}
                onChange={(e) => setMinutes(Math.max(0, Math.min(59, Number(e.target.value.replace(/\D/g, "")) || 0)))}
                className="w-14 rounded border border-slate-700 bg-slate-950 px-2 py-2 text-white"
              /> m
            </div>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          {[15, 30, 45, 60, 120, 240, 480].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => bumpTime(m)}
              className="rounded border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              +{m < 60 ? `${m}m` : `${m / 60}h`}
            </button>
          ))}
        </div>

        {brokenChainPreview && (
          <label className="flex items-start gap-2 rounded border border-yellow-700 bg-yellow-900/20 p-3 text-xs text-yellow-200">
            <input
              type="checkbox"
              checked={allowBrokenChain}
              onChange={(e) => setAllowBrokenChain(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <strong>{t("routeForm.outsideTitle")}</strong> {t("routeForm.outsideBody", { zone: fromZone })}
            </span>
          </label>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-700 px-4 py-2 text-sm text-slate-300"
          >{t("common.cancel")}</button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {t(submitting ? "routeForm.adding" : "routeForm.addHop")}
          </button>
        </div>
      </form>
    </div>
  );
}
