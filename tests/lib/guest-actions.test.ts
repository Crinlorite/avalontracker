// Invitado → Discord conservando sus mapas: si la reclamación se rechaza por una
// solicitud de borrado pendiente, no se entra con Discord.
import { it, expect, vi, afterEach } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ signIn }));
afterEach(() => { vi.unstubAllGlobals(); signIn.mockClear(); });

it("con la reclamación aceptada entra con Discord", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetchMock);
  const blocked = vi.fn();
  await keepMapsWithDiscord("/dashboard", blocked);
  expect(fetchMock).toHaveBeenCalledWith("/api/guest/claim", { method: "POST" });
  expect(signIn).toHaveBeenCalledWith("discord", { callbackUrl: "/dashboard" }); expect(blocked).not.toHaveBeenCalled();
});

it("con 409 avisa y no entra con Discord", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 409 })));
  const blocked = vi.fn();
  await keepMapsWithDiscord("/dashboard", blocked);
  expect(signIn).not.toHaveBeenCalled(); expect(blocked).toHaveBeenCalledTimes(1);
});

it("si la reclamación no llega (sin red), entra con Discord como hasta ahora", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("sin red"); }));
  await keepMapsWithDiscord("/map");
  expect(signIn).toHaveBeenCalledWith("discord", { callbackUrl: "/map" });
});
