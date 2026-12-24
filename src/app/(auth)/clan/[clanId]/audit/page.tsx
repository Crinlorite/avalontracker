"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { PageHeader } from "@/components/layout/PageHeader";
import { useLanguage } from "@/contexts/LanguageContext";

type AuditEntry = {
  id: number; action: string; details: Record<string, unknown> | null; createdAt: string;
  user: { id: string; discordUsername: string; globalNickname: string | null; displayName: string | null };
};
type AuditResponse = { data: AuditEntry[]; pagination: { page: number; limit: number; total: number; totalPages: number } };

export default function AuditPage() {
  const { clanId } = useParams() as { clanId: string };
  const { t, lang } = useLanguage();
  const actionLabel = (action: string) => {
    const key = `audit.event.${action}`;
    const text = t(key);
    return text === key ? action : text; // acción nueva sin texto: su código
  };
  const [page, setPage] = useState(1);
  const { data, error, isLoading, mutate } = useSWR<AuditResponse>(`/api/clans/${clanId}/audit?page=${page}&limit=20`);

  // El endpoint GET de audit ya gatea a ADMIN; si llegamos aquí somos
  // ADMIN del clan y podemos borrar entradas del audit propio. RBAC
  // puro: ADMIN del clan actúa solo sobre su propio audit log, no
  // sobre los de otros clanes.

  async function removeEntry(id: number) {
    if (!confirm(t("audit.confirmDelete"))) return;
    const res = await fetch(`/api/clans/${clanId}/audit?id=${id}`, { method: "DELETE" });
    if (res.ok) { toast.success(t("audit.deleted")); mutate(); }
    else toast.error(t("audit.deleteError"));
  }

  if (error?.status === 403) {
    return <div className="rounded-lg border border-slate-800 bg-slate-900 p-8 text-center text-slate-400">{t("audit.adminOnly")}</div>;
  }

  return (
    <div className="space-y-4">
      <PageHeader>
        <h1 className="text-2xl font-bold text-white">{t("nav.audit")}</h1>
      </PageHeader>

      {isLoading && <div className="text-slate-400">{t("common.loading")}</div>}

      {!isLoading && (data?.data.length ?? 0) === 0 && (
        <div className="rounded-lg border border-slate-800 bg-slate-900 p-8 text-center text-slate-400">{t("audit.empty")}</div>
      )}

      {(data?.data.length ?? 0) > 0 && (
        <>
          <div className="overflow-x-auto rounded-lg border border-slate-800">
            <table className="w-full text-sm">
              <thead className="bg-slate-900">
                <tr>
                  <th className="px-3 py-2 text-left text-xs uppercase text-slate-400">{t("audit.date")}</th>
                  <th className="px-3 py-2 text-left text-xs uppercase text-slate-400">{t("members.user")}</th>
                  <th className="px-3 py-2 text-left text-xs uppercase text-slate-400">{t("audit.action")}</th>
                  <th className="px-3 py-2 text-left text-xs uppercase text-slate-400">{t("audit.details")}</th>
                  <th className="px-3 py-2 text-right text-xs uppercase text-slate-400">•</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {data!.data.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-400">{new Date(e.createdAt).toLocaleString(lang, { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="px-3 py-2 text-white">{e.user.displayName ?? e.user.globalNickname ?? e.user.discordUsername}</td>
                    <td className="px-3 py-2 text-slate-300">{actionLabel(e.action)}</td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-500">{e.details ? JSON.stringify(e.details) : "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => removeEntry(e.id)}
                        className="text-xs text-red-400 hover:text-red-300"
                        title={t("audit.deleteHint")}
                      >
                        🗑
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between">
            <button disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded border border-slate-700 px-3 py-1 text-sm text-slate-300 disabled:opacity-50">{t("audit.previous")}</button>
            <span className="text-sm text-slate-500">{t("audit.page", { page: data!.pagination.page, total: data!.pagination.totalPages, events: data!.pagination.total })}</span>
            <button disabled={page >= data!.pagination.totalPages} onClick={() => setPage((p) => p + 1)} className="rounded border border-slate-700 px-3 py-1 text-sm text-slate-300 disabled:opacity-50">{t("audit.next")}</button>
          </div>
        </>
      )}
    </div>
  );
}
