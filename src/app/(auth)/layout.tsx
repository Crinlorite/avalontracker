import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Sidebar } from "@/components/layout/Sidebar";
import { SidebarToggleProvider } from "@/components/layout/SidebarToggleContext";
import { VigilHealthBanner } from "@/components/layout/VigilHealthBanner";
import { DeletionBanner } from "@/components/account/DeletionBanner";
import { AccountGone } from "@/components/account/AccountGone";
import { prisma } from "@/lib/prisma";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/");
  }

  // Sesión de una cuenta que ya no existe (borrada): ni menú ni páginas privadas.
  // Se dice cuándo se borró, si hay registro, y se cierra la sesión.
  const userId = session.user.id;
  const alive = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }) : null;
  if (!alive) {
    const closed = userId
      ? await prisma.accountDeletionRequest.findFirst({
          where: { userId, status: { in: ["DONE", "GONE"] } }, orderBy: { closedAt: "desc" }, select: { closedAt: true },
        })
      : null;
    return <AccountGone deletedAt={closed?.closedAt?.toISOString() ?? null} />;
  }

  return (
    <SidebarToggleProvider>
      <VigilHealthBanner />
      <div className="flex min-h-screen bg-gray-950">
        <Sidebar />
        <main className="flex-1 overflow-y-auto md:ml-64">
          {/* p-4 en mobile (sin pt extra — ya no hay botón fixed,
              el hamburger lo renderiza cada página inline en su
              header junto a ViewToggle/etc). */}
          <div className="p-4 md:p-8">
            <DeletionBanner />
            {children}
          </div>
        <footer className="border-t border-slate-800/60 px-4 py-6 text-center text-xs text-slate-500">
          <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link href="/feedback" className="hover:text-slate-300">📝 Feedback</Link>
            <span aria-hidden className="text-slate-700">·</span>
            <a href="https://royalforge.app" target="_blank" rel="noopener noreferrer" className="hover:text-slate-300">
              🛡️ Royal Forge
            </a>
            <span aria-hidden className="text-slate-700">·</span>
            <Link href="/legal/terms" className="hover:text-slate-300">Términos</Link>
            <span aria-hidden className="text-slate-700">·</span>
            <Link href="/legal/aviso-legal" className="hover:text-slate-300">Aviso legal</Link>
            <span aria-hidden className="text-slate-700">·</span>
            <Link href="/legal/privacy" className="hover:text-slate-300">Privacidad</Link>
          </nav>
            <p className="mt-3 text-base font-semibold text-slate-300">
              Avalon Tracker
              <span className="font-normal text-slate-500"> · by </span>
              <a
                href="https://crintech.pro"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-indigo-400 underline-offset-2 hover:underline"
              >
                Crintech Studios
              </a>
            </p>
            <p className="mt-2">
              Albion Online es una marca de Sandbox Interactive GmbH. Avalon Tracker es una herramienta de fans sin
              afiliación oficial.
            </p>
          </footer>
        </main>
      </div>
    </SidebarToggleProvider>
  );
}
