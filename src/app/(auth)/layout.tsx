import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { AppFooter } from "@/components/layout/AppFooter";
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
          <AppFooter />
        </main>
      </div>
    </SidebarToggleProvider>
  );
}
