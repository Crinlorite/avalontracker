"use client";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";
export default function NotFound() {
  const { t } = useLanguage();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <div className="space-y-4 text-center">
        <h1 className="text-5xl font-bold text-white">404</h1>
        <p className="text-slate-400">{t("page.notFound")}</p>
        <Link href="/dashboard" className="inline-block rounded bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">{t("page.goDashboard")}</Link>
      </div>
    </div>
  );
}
