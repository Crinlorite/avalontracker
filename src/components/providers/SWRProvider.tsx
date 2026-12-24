"use client";
import { SWRConfig } from "swr";
import { fetcher, ApiError } from "@/lib/fetcher";
import toast from "react-hot-toast";
import type { ReactNode } from "react";
import { useLanguage } from "@/contexts/LanguageContext";

export function SWRProvider({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  return (
    <SWRConfig
      value={{
        fetcher,
        onError: (err) => {
          if (err instanceof ApiError) {
            if (err.status === 503) toast.error(t("status.degraded"));
            else if (err.status >= 500) toast.error(t("status.serverError"));
            else if (err.status === 401) { /* redirect se gestiona en middleware */ }
          }
        },
        revalidateOnFocus: true,
        shouldRetryOnError: false,
      }}
    >
      {children}
    </SWRConfig>
  );
}
