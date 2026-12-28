// Entrar con Discord para conservar los mapas de invitado: si no se pueden pasar, no se
// cambia de cuenta (la sesión de invitado sigue siendo la que ve sus mapas).
import { it, expect, vi, beforeEach } from "vitest";

type Callbacks = { signIn: (a: unknown) => Promise<boolean | string>; jwt: (a: unknown) => Promise<Record<string, unknown>> };
const h = vi.hoisted(() => ({
  callbacks: null as unknown, claim: undefined as string | undefined, deleted: [] as string[],
  merge: vi.fn<(guest: string, user: string) => Promise<number>>(async () => 2),
}));
vi.mock("next-auth", () => ({ default: (cfg: { callbacks: unknown }) => { h.callbacks = cfg.callbacks; return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }; } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (h.claim ? { value: h.claim } : undefined), delete: (n: string) => { h.deleted.push(n); } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { upsert: vi.fn(async () => ({ id: "cuentareal01" })), findUnique: vi.fn(async () => ({ id: "cuentareal01" })) } } }));
vi.mock("@/lib/vigil-bot-client", () => ({ fetchUserClans: vi.fn(async () => []) }));
vi.mock("@/lib/guest", () => ({
  CLAIM_COOKIE: "avalon_guest_claim", createGuestUser: vi.fn(), mergeGuestInto: h.merge,
  verifyClaim: (v?: string) => (v === "firmada" ? "invitado0001" : null),
}));

const discord = { user: { name: "ana" }, profile: { username: "ana" }, account: { provider: "discord", providerAccountId: "123456789012345678" } };
const callbacks = async () => { await import("@/lib/auth"); return h.callbacks as Callbacks; };
beforeEach(() => { h.claim = undefined; h.deleted = []; h.merge.mockClear(); });

it("con la reclamación firmada pasa los mapas una sola vez y entra", async () => {
  const cb = await callbacks(); h.claim = "firmada";
  expect(await cb.signIn(discord)).toBe(true);
  await cb.jwt({ token: {}, trigger: "signIn", ...discord });
  expect(h.merge).toHaveBeenCalledExactlyOnceWith("invitado0001", "cuentareal01");
  expect(h.deleted).toEqual(["avalon_guest_claim"]);
});

it("si no se pueden pasar, no se cambia de cuenta: vuelve al panel con el aviso", async () => {
  const cb = await callbacks(); h.claim = "firmada";
  h.merge.mockRejectedValueOnce(new Error("la base no responde"));
  expect(await cb.signIn(discord)).toBe("/dashboard?guest=keep-failed");
  expect(h.deleted).toEqual([]); // la reclamación sigue valiendo para reintentar
});

it("sin reclamación entra sin más", async () => {
  const cb = await callbacks();
  expect(await cb.signIn(discord)).toBe(true);
  expect(h.merge).not.toHaveBeenCalled();
});
