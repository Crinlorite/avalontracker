"use client";
import { useLanguage } from "@/contexts/LanguageContext";

export default function Loading() {
  const { t } = useLanguage();
  return (
    <div role="status" className="flex min-h-screen items-center justify-center bg-slate-950">
      <div className="h-12 w-12 motion-safe:animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
