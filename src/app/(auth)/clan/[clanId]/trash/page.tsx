"use client";
import { useParams } from "next/navigation";
import useSWR, { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { useState } from "react";
import { useClan } from "@/hooks/useClan";
import { canDelete } from "@/lib/role-ui";
import { PageHeader } from "@/components/layout/PageHeader";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiErrorText } from "@/lib/api-error-text";
import { QUICK_TIME_MINUTES } from "@/lib/time";

type ZoneInfo = {
  id: number;
  name: string;
  type: string;
  tier: number | null;
  hasHideout: boolean;
  isRest: boolean;
};
type TrashHop = {
  id: number;
  order: number;
  portalSize: number;
  expiresAt: string;
  deletedAt: string;
  fromZone: ZoneInfo;
  toZone: ZoneInfo;
};
type TrashEvent = {
  routeId: string;
  routeNotes: string | null;
  routeStatus: string;
  createdBy: string;
  deletedAt: string;
  expiresAt: string; // hard-delete time
  remainingMs: number;
  hops: TrashHop[];
};
type TrashResponse = { events: TrashEvent[]; now: string };

function formatRemaining(ms: number, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (ms <= 0) return t("trash.expiresNow");
  const totalMin = Math.floor(ms / 60_000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (days > 0) return t("trash.daysRemaining", { d: days, h: hours });
  if (hours > 0) return t("trash.hoursRemaining", { h: hours, m: mins });
  return t("trash.minutesRemaining", { value: mins });
}

// Color del countdown: verde si > 24h, ámbar 4-24h, rojo si <4h.
function colorForRemaining(ms: number): string {
  const hours = ms / 3_600_000;
  if (hours < 4) return "#ef4444";
  if (hours < 24) return "#f59e0b";
  return "#22c55e";
}

export default function TrashPage() {
  const { clanId } = useParams() as { clanId: string };
  const { t, lang } = useLanguage();
  const { clan } = useClan(clanId);
  const canRestore = canDelete(clan?.myRole ?? null); // mismo umbral que borrar

  const { data, error, isLoading } = useSWR<TrashResponse>(
    clanId ? `/api/clans/${clanId}/trash` : null,
    { refreshInterval: 30_000 }, // refresca el countdown cada 30s
  );
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  // Borrado cuyos portales han caducado todos: antes de recuperarlo se pregunta cuánto les queda.
  const [askTimeKey, setAskTimeKey] = useState<string | null>(null);

  async function restore(ev: TrashEvent, extendMinutes?: number) {
    const key = `${ev.routeId}:${ev.deletedAt}`;
    setRestoringKey(key);
    try {
      const res = await fetch(`/api/clans/${clanId}/routes/${ev.routeId}/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hopIds: ev.hops.map((h) => h.id), extendMinutes }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body?.error?.reason === "ROUTE_EXPIRED") {
        setAskTimeKey(key);
        return;
      }
      if (!res.ok) {
        toast.error(apiErrorText(body, t, lang, "trash.restoreError"));
        return;
      }
      setAskTimeKey(null);
      toast.success(
        body?.reactivated
          ? t("trash.restoredActive")
          : t("trash.restoredHops", { count: body?.restored ?? ev.hops.length }),
      );
      globalMutate(`/api/clans/${clanId}/trash`);
      globalMutate((k) => typeof k === "string" && k.startsWith(`/api/clans/${clanId}/routes`));
    } catch {
      toast.error(t("toast.networkError"));
    } finally {
      setRestoringKey(null);
    }
  }

  if (isLoading) return <div className="text-slate-400">{t("trash.loading")}</div>;
  if (error) return <div className="text-red-400">{t("trash.loadError")}</div>;
  const events = data?.events ?? [];

  return (
    <div className="space-y-4">
      <PageHeader>
        <h1 className="text-2xl font-bold text-white">{t("trash.title")}</h1>
        <p className="text-sm text-slate-400">
          {t("trash.subtitle")}
        </p>
      </PageHeader>

      {events.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-8 text-center text-slate-400">
          {t("trash.empty")}
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => {
            const key = `${ev.routeId}:${ev.deletedAt}`;
            const remainingColor = colorForRemaining(ev.remainingMs);
            const isExpired = ev.routeStatus === "EXPIRED";
            return (
              <div
                key={key}
                className="rounded-lg border border-slate-800 bg-slate-900 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex-1 min-w-0 space-y-2">
                    {/* Cadena de zonas */}
                    <div className="flex flex-wrap items-center gap-1 text-sm">
                      {ev.hops.map((h, i) => (
                        <span key={h.id} className="flex items-center gap-1">
                          {i === 0 && <span className="text-white">{h.fromZone.name}</span>}
                          <span className="text-slate-500">→</span>
                          <span className="text-white">{h.toZone.name}</span>
                          <span className="rounded bg-slate-800 px-1 text-[10px] text-slate-300">
                            {h.portalSize}p
                          </span>
                        </span>
                      ))}
                    </div>
                    {/* Meta */}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>
                        {t("trash.deletedAt")}{" "}
                        {new Date(ev.deletedAt).toLocaleString(lang, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </span>
                      <span>
                        {t("routes.col.createdBy")}: <span className="text-slate-300">{ev.createdBy || t("members.anonymous")}</span>
                      </span>
                      {isExpired && (
                        <span className="rounded bg-amber-900/40 px-2 py-0.5 text-amber-300">
                          {t("trash.chainExpired")}
                        </span>
                      )}
                      {ev.routeNotes && (
                        <span className="italic">&ldquo;{ev.routeNotes}&rdquo;</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className="font-mono text-xs"
                      style={{ color: remainingColor }}
                      title={t("trash.permanentAt", { date: new Date(ev.expiresAt).toLocaleString(lang) })}
                    >
                      {formatRemaining(ev.remainingMs, t)}
                    </span>
                    {canRestore && (
                      <button
                        onClick={() => restore(ev)}
                        disabled={restoringKey === key || ev.remainingMs <= 0}
                        className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-600 disabled:opacity-50"
                        title={t("trash.restoreHint")}
                      >
                        {restoringKey === key ? "…" : t("trash.recover")}
                      </button>
                    )}
                  </div>
                </div>
                {askTimeKey === key && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3" role="group" aria-label={t("trash.expiredAskTime")}>
                    <p className="w-full text-sm text-amber-200">{t("trash.expiredAskTime")}</p>
                    {QUICK_TIME_MINUTES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => restore(ev, m)}
                        disabled={restoringKey === key}
                        className="rounded border border-emerald-700 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/40 disabled:opacity-50"
                      >
                        {m < 60 ? `${m}m` : `${m / 60}h`}
                      </button>
                    ))}
                    <button type="button" onClick={() => setAskTimeKey(null)} className="rounded px-3 py-1.5 text-xs text-slate-400 hover:text-white">
                      {t("common.cancel")}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
