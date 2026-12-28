"use client";
import { signIn } from "next-auth/react";

// Invitado → cuenta de Discord conservando sus mapas: primero la cookie
// firmada de reclamación y después el login normal de Discord. Sin esa cookie
// los mapas se quedarían en la cuenta de invitado, así que si no se consigue NO
// se entra: `onStopped` recibe la clave del texto que lo explica. Un 400 dice que
// la sesión ya no es de invitado y no hay nada que conservar.
export async function keepMapsWithDiscord(callbackUrl: string, onStopped: (textKey: string) => void): Promise<void> {
  const res = await fetch("/api/guest/claim", { method: "POST" }).catch(() => undefined);
  if (!res?.ok && res?.status !== 400) {
    onStopped(res?.status === 409 ? "deletion.mergeBlocked" : "guest.keepFailed");
    return;
  }
  await signIn("discord", { callbackUrl });
}
