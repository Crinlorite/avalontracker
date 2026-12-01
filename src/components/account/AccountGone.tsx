"use client";
import { useEffect } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatMadridDate } from "@/lib/time";

// Cierra la sesión de una cuenta que ya no existe. Con mensaje, sin salir de la
// página (el usuario lo lee y pulsa «Ir al inicio»); sin mensaje, al inicio. Un
// componente de servidor no puede borrar la cookie, y redirigir a «/» con la
// cookie viva entraría en bucle (la portada manda a /dashboard).
export async function endDeadSession(withNotice: boolean): Promise<void> {
  if (withNotice) await signOut({ redirect: false });
  else await signOut({ callbackUrl: "/" });
}

// La sesión es de una cuenta borrada: se dice (si hubo borrado) y se cierra.
export function AccountGone({ deletedAt }: { deletedAt: string | null }) {
  const { lang, t } = useLanguage();
  // Se cierra cuando ha terminado la primera lectura de la sesión: Auth.js renueva la cookie en cada lectura, y una
  // lectura que volviera después del cierre la resucitaría (pasa al volver a abrir la web tras el borrado).
  const { status } = useSession();
  useEffect(() => { if (status !== "loading") void endDeadSession(deletedAt !== null); }, [deletedAt, status]);
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center">
        {deletedAt ? (
          <>
            <p className="text-white">{t("deletion.done", { date: formatMadridDate(deletedAt, lang) })}</p>
            <Link href="/" className="mt-5 inline-block rounded-xl bg-indigo-600 px-6 py-3 font-semibold text-white hover:bg-indigo-500">
              {t("deletion.goHome")}
            </Link>
          </>
        ) : (
          <p className="text-slate-300">{t("common.loading")}</p>
        )}
      </div>
    </main>
  );
}
