"use client";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import useSWR from "swr";
import Link from "next/link";
import toast from "react-hot-toast";
import { useClan, type ClanAnchorZone } from "@/hooks/useClan";
import { useMe } from "@/hooks/useMe";
import { RoleMappingEditor } from "@/components/clan/RoleMappingEditor";
import { ConvertToClan } from "@/components/clan/ConvertToClan";
import { ShareLinksPanel } from "@/components/clan/ShareLinksPanel";
import { ZoneAutocomplete } from "@/components/zones/ZoneAutocomplete";
import { PageHeader } from "@/components/layout/PageHeader";
import { canAdmin, roleLabel } from "@/lib/role-ui";
import { useLanguage } from "@/contexts/LanguageContext";
import type { AppRole } from "@/generated/prisma/client";
import { apiErrorText, thrownText } from "@/lib/api-error-text";

type MemberRow = { userId: string; appRole: AppRole | null };

export default function SettingsPage() {
  const { clanId } = useParams() as { clanId: string };
  const { t, lang } = useLanguage();
  const router = useRouter();
  const { clan, mutate } = useClan(clanId);
  const { me } = useMe();
  const { data: members = [], isLoading: membersLoading } = useSWR<MemberRow[]>(
    clanId ? `/api/clans/${clanId}/members` : null
  );
  const [name, setName] = useState("");
  const [webhook, setWebhook] = useState("");
  const [anchorSearch, setAnchorSearch] = useState("");
  const [saving, setSaving] = useState(false);

  if (!clan || !me || membersLoading) return <div className="text-slate-400">{t("common.loading")}</div>;

  const myRole = members.find((m) => m.userId === me.id)?.appRole ?? null;
  const allowed = canAdmin(myRole);

  if (!allowed) {
    return (
      <div className="space-y-4">
        <PageHeader>
          <h1 className="text-2xl font-bold text-white">{t("settings.title", { name: clan.name })}</h1>
        </PageHeader>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center">
          <div className="mx-auto mb-3 inline-block rounded-full bg-slate-800 px-3 py-1 text-xs uppercase text-slate-400">
            {t("settings.restricted")}
          </div>
          <p className="text-slate-300">
            {t("settings.adminOnly")}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {t("settings.yourRole", { role: roleLabel(myRole, t) })}
          </p>
          <Link
            href={`/clan/${clanId}`}
            className="mt-6 inline-block rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            {t("settings.backToMap")}
          </Link>
        </div>
      </div>
    );
  }

  async function save(patch: Record<string, unknown>) {
    setSaving(true);
    try {
      const res = await fetch(`/api/clans/${clanId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error(apiErrorText(await res.json().catch(() => null), t, lang, "settings.saveError"));
      toast.success(t("toast.saved"));
      mutate();
    } catch (e: unknown) {
      toast.error(thrownText(e, t));
    } finally {
      setSaving(false);
    }
  }

  async function testWebhook() {
    const res = await fetch(`/api/clans/${clanId}/webhook-test`, { method: "POST" });
    const body = await res.json().catch(() => ({}));
    if (res.ok) toast.success(t("settings.testSent"));
    else toast.error(apiErrorText(body, t, lang, "settings.testError"));
  }

  async function deleteClan() {
    if (!confirm(t("settings.confirmDelete", { name: clan?.name ?? "" }))) return;
    const res = await fetch(`/api/clans/${clanId}`, { method: "DELETE" });
    if (res.ok) { toast.success(t("settings.clanDeleted", { name: clan?.name ?? "" })); router.push("/dashboard"); }
    else toast.error(apiErrorText(await res.json().catch(() => null), t, lang, "audit.deleteError"));
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold text-white">{t("settings.title", { name: clan.name })}</h1>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="mb-4 text-lg font-semibold text-white">{t("settings.identity")}</h2>
        <div className="space-y-4">
          <label className="block">
            <span className="text-sm text-slate-300">{t("settings.name")}</span>
            <div className="mt-1 flex gap-2">
              <input defaultValue={clan.name} onChange={(e) => setName(e.target.value)} className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-white" />
              <button disabled={!name || saving} onClick={() => save({ name })} className="rounded bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50">{t("common.save")}</button>
            </div>
          </label>
          {clan.kind !== "PERSONAL" && <div>
            <span className="text-sm text-slate-300">{t("settings.guild")}</span>
            <div className="mt-1 rounded border border-slate-700 bg-slate-950 px-3 py-2">
              <div className="text-white">{clan.discordGuildName}</div>
              <div className="font-mono text-xs text-slate-500">{clan.discordGuildId}</div>
            </div>
          </div>}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="mb-4 text-lg font-semibold text-white">{t("settings.webhook")}</h2>
        <div className="space-y-3">
          <input
            defaultValue={clan.discordWebhookUrl ?? ""}
            onChange={(e) => setWebhook(e.target.value)}
            placeholder="https://discord.com/api/webhooks/…"
            className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-white"
          />
          <div className="flex gap-2">
            <button disabled={saving} onClick={() => save({ discordWebhookUrl: webhook || null })} className="rounded bg-indigo-600 px-3 py-2 text-sm text-white">{t("common.save")}</button>
            <button disabled={!clan.discordWebhookUrl} onClick={testWebhook} className="rounded border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:opacity-50">{t("settings.test")}</button>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
        <h2 className="mb-4 text-lg font-semibold text-white">{t("settings.anchor")}</h2>
        <AnchorPicker clanId={clanId} currentAnchor={clan.anchorZone ?? null} onUpdated={() => mutate()} />
      </section>

      {clan.kind === "PERSONAL" ? (
        <>
          <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-6">
            <ShareLinksHeading />
            <ShareLinksPanel clanId={clanId} />
          </section>
          <section className="rounded-xl border border-indigo-800/60 bg-indigo-950/30 p-6">
            <ConvertHeading />
            <ConvertToClan clanId={clanId} isGuest={me.isGuest} onDone={() => { mutate(); router.refresh(); }} />
          </section>
        </>
      ) : (
        <section>
          <h2 className="mb-4 text-lg font-semibold text-white">{t("roles.title")}</h2>
          <RoleMappingEditor clanId={clanId} />
        </section>
      )}

      <section className="rounded-xl border border-red-900/50 bg-red-950/30 p-6">
        <h2 className="mb-2 text-lg font-semibold text-red-200">{t("settings.danger")}</h2>
        <p className="mb-3 text-sm text-red-300">{t(clan.kind === "PERSONAL" ? "settings.deleteMapHelp" : "settings.deleteClanHelp")}</p>
        <button onClick={deleteClan} className="rounded bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500">{t(clan.kind === "PERSONAL" ? "settings.deleteMap" : "settings.deleteClan")}</button>
      </section>
    </div>
  );
}

function AnchorPicker({
  clanId, currentAnchor, onUpdated,
}: { clanId: string; currentAnchor: ClanAnchorZone | null; onUpdated: () => void }) {
  const { t, lang } = useLanguage();
  const [zoneName, setZoneName] = useState("");
  const [saving, setSaving] = useState(false);

  async function resolveZoneIdByName(name: string): Promise<number | null> {
    const res = await fetch(`/api/zones?q=${encodeURIComponent(name)}`);
    if (!res.ok) return null;
    const zones = (await res.json()) as Array<{ id: number; name: string }>;
    const exact = zones.find((z) => z.name.toLowerCase() === name.toLowerCase());
    return exact?.id ?? null;
  }

  async function save(zoneId: number | null) {
    setSaving(true);
    try {
      const res = await fetch(`/api/clans/${clanId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ anchorZoneId: zoneId }),
      });
      if (!res.ok) throw new Error(apiErrorText(await res.json().catch(() => null), t, lang, "settings.saveError"));
      toast.success(t(zoneId ? "settings.anchorSaved" : "settings.anchorRemoved"));
      setZoneName("");
      onUpdated();
    } catch (e: unknown) {
      toast.error(thrownText(e, t));
    } finally {
      setSaving(false);
    }
  }

  async function setAnchorFromName() {
    const trimmed = zoneName.trim();
    if (!trimmed) return toast.error(t("settings.anchorNeedName"));
    const zoneId = await resolveZoneIdByName(trimmed);
    if (!zoneId) return toast.error(t("settings.anchorNotFound", { zone: trimmed }));
    await save(zoneId);
  }

  return (
    <div className="space-y-3">
      <div className="rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
        <span className="text-slate-400">{t("settings.anchorCurrent")}</span>{" "}
        {currentAnchor ? (
          <span className="text-white">
            {currentAnchor.name}
            <span className="ml-2 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] uppercase text-slate-200">{currentAnchor.type}</span>
            {currentAnchor.tier != null && (
              <span className="ml-1 rounded bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200">T{currentAnchor.tier}</span>
            )}
          </span>
        ) : (
          <span className="italic text-slate-500">{t("settings.anchorNone")}</span>
        )}
      </div>

      <div>
        <span className="text-xs text-slate-400">{t("settings.anchorNew")}</span>
        <div className="mt-1 flex flex-wrap gap-2">
          <div className="min-w-[11rem] flex-1">
            <ZoneAutocomplete
              value={zoneName}
              onChange={setZoneName}
              placeholder={t("settings.anchorPlaceholder")}
              disabled={saving}
            />
          </div>
          <button
            type="button"
            disabled={saving || !zoneName.trim()}
            onClick={setAnchorFromName}
            className="rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {t("settings.anchorSet")}
          </button>
          {currentAnchor && (
            <button
              type="button"
              disabled={saving}
              onClick={() => save(null)}
              className="rounded border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-50"
            >
              {t("common.remove")}
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {t("settings.anchorHelp")}
        </p>
      </div>
    </div>
  );
}

function ShareLinksHeading() {
  const { t } = useLanguage();
  return <h2 className="mb-3 text-lg font-semibold text-white">{t("shareLinks.title")}</h2>;
}

function ConvertHeading() {
  const { t } = useLanguage();
  return <h2 className="mb-3 text-lg font-semibold text-white">{t("convert.title")}</h2>;
}
