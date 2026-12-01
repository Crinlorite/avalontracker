"use client";
import useSWR from "swr";
import { DELETION_URL, type DeletionInfo } from "@/components/account/deletion-client";
import type { ApiError } from "@/lib/fetcher";

// Solicitud de borrado de la propia cuenta (o { status: "none" }).
export function useDeletionRequest() {
  const { data, error, mutate } = useSWR<DeletionInfo, ApiError>(DELETION_URL);
  return { info: data, error, mutate };
}
