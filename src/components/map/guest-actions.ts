"use client";
import { signIn } from "next-auth/react";

// Invitado → cuenta de Discord conservando sus mapas: primero la cookie
// firmada de reclamación y después el login normal de Discord. Si la
// reclamación se rechaza (409: el invitado tiene una solicitud de borrado
// pendiente) se avisa con `onBlocked` y NO se entra con Discord.
export async function keepMapsWithDiscord(callbackUrl = "/dashboard", onBlocked?: () => void): Promise<void> {
  const res = await fetch("/api/guest/claim", { method: "POST" }).catch(() => undefined);
  if (res?.status === 409) {
    onBlocked?.();
    return;
  }
  await signIn("discord", { callbackUrl });
}
