"use client";
import { BaseEdge, EdgeLabelRenderer, getStraightPath, type EdgeProps } from "@xyflow/react";
import { edgeColorForHop, edgeWidthForPortal, edgeDashForHop } from "./graph-colors";
import { formatCountdown, secondsLeft } from "@/lib/time";
import type { HopView } from "@/hooks/useClanRoutes";
import { useLanguage } from "@/contexts/LanguageContext";

type RouteEdgeData = { hop: HopView; routeId: string; readOnly?: boolean };

export function RouteEdge(props: EdgeProps) {
  const { t } = useLanguage();
  const { sourceX, sourceY, targetX, targetY, data } = props;
  const [path, labelX, labelY] = getStraightPath({ sourceX, sourceY, targetX, targetY });
  const dMaybe = data as unknown as RouteEdgeData | undefined;
  if (!dMaybe) return null;
  const d = dMaybe;
  const color = edgeColorForHop(d.hop);
  const width = edgeWidthForPortal(d.hop.portalSize);
  const dash = edgeDashForHop(d.hop);

  // Click en el label dispara un evento custom que ClanGraph escucha
  // a nivel del contenedor — más simple que pasar una callback por
  // todos los edges. Detail trae routeId + hopId para que el listener
  // resuelva la hop completa de los routes.
  function emitTimerClick(e: React.MouseEvent) {
    e.stopPropagation();
    const ev = new CustomEvent("avalon:edit-hop-time", {
      detail: { routeId: d.routeId, hopId: d.hop.id },
      bubbles: true,
    });
    (e.target as HTMLElement).dispatchEvent(ev);
  }

  // Click derecho sobre el timer dispara un context menu específico
  // del temporizador (solo opciones de añadir tiempo, sin borrar). El
  // stopPropagation evita que ReactFlow trate este click derecho como
  // "click derecho sobre edge" (que sí mostraría también borrar).
  // preventDefault suprime el menu nativo del browser.
  function emitTimerContextMenu(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const ev = new CustomEvent("avalon:timer-context-menu", {
      detail: { routeId: d.routeId, hopId: d.hop.id, x: e.clientX, y: e.clientY },
      bubbles: true,
    });
    (e.target as HTMLElement).dispatchEvent(ev);
  }

  const status = d.hop.status === "WATCHED" ? t("hop.watched") : d.hop.status === "COLLAPSED" ? t("hop.collapsed") : null;
  const countdown = formatCountdown(secondsLeft(d.hop.expiresAt));
  // El nombre dice de qué portal es: en el mapa solo se ve por dónde pasa la línea.
  const name = `${d.hop.fromZone.name} → ${d.hop.toZone.name}, ${[countdown, `${d.hop.portalSize}p`, status].filter(Boolean).join(", ")}`;
  const box = "rounded bg-slate-900/90 px-2 py-0.5 text-[10px] font-mono text-white border border-slate-700";
  const face = (
    <>
      <span style={{ color }}>{countdown}</span>
      <span className="mx-1 text-slate-500">·</span>
      <span>{d.hop.portalSize}p</span>
      {d.hop.status === "COLLAPSED" && <span className="ml-1 text-slate-400">✕</span>}
      {d.hop.status === "WATCHED" && <span className="ml-1" title={t("hop.watched")}>👁</span>}
    </>
  );

  return (
    <>
      <BaseEdge path={path} style={{ stroke: color, strokeWidth: width, strokeDasharray: dash }} />
      <EdgeLabelRenderer>
        <div
          style={{ position: "absolute", transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`, pointerEvents: "all" }}
        >
          {d.readOnly ? (
            <div className={box}><span className="sr-only">{name}</span><span aria-hidden>{face}</span></div>
          ) : (
            <button
              type="button"
              aria-label={`${t("editTime.title")}: ${name}`}
              title={t("map.timerHint")}
              className={`${box} block cursor-pointer hover:border-slate-500 focus-visible:outline-2 focus-visible:outline-indigo-400`}
              onClick={emitTimerClick}
              onContextMenu={emitTimerContextMenu}
            >
              {face}
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
