// Invitado → Discord conservando sus mapas: si el paso previo no sale bien, no se entra
// con Discord y se dice por qué.
import { it, expect, vi, afterEach } from "vitest";

const signIn = vi.hoisted(() => vi.fn());
vi.mock("next-auth/react", () => ({ signIn }));
afterEach(() => { vi.unstubAllGlobals(); signIn.mockClear(); });

it("con la reclamación aceptada entra con Discord", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  const fetchMock = vi.fn(async () => new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetchMock);
  const stopped = vi.fn();
  await keepMapsWithDiscord("/dashboard", stopped);
  expect(fetchMock).toHaveBeenCalledWith("/api/guest/claim", { method: "POST" });
  expect(signIn).toHaveBeenCalledWith("discord", { callbackUrl: "/dashboard" }); expect(stopped).not.toHaveBeenCalled();
});

it("con 409 avisa y no entra con Discord", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 409 })));
  const stopped = vi.fn();
  await keepMapsWithDiscord("/dashboard", stopped);
  expect(signIn).not.toHaveBeenCalled(); expect(stopped).toHaveBeenCalledExactlyOnceWith("deletion.mergeBlocked");
});

it.each([401, 429, 500, 503])("con un %i no entra con Discord: los mapas se quedarían en la cuenta de invitado", async (status) => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
  const stopped = vi.fn();
  await keepMapsWithDiscord("/map", stopped);
  expect(signIn).not.toHaveBeenCalled(); expect(stopped).toHaveBeenCalledExactlyOnceWith("guest.keepFailed");
});

it("sin red tampoco entra, y lo dice", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("sin red"); }));
  const stopped = vi.fn();
  await keepMapsWithDiscord("/map", stopped);
  expect(signIn).not.toHaveBeenCalled(); expect(stopped).toHaveBeenCalledExactlyOnceWith("guest.keepFailed");
});

it("si la sesión ya no es de invitado (400) no hay nada que conservar: entra", async () => {
  const { keepMapsWithDiscord } = await import("@/components/map/guest-actions");
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
  const stopped = vi.fn();
  await keepMapsWithDiscord("/map", stopped);
  expect(signIn).toHaveBeenCalledWith("discord", { callbackUrl: "/map" }); expect(stopped).not.toHaveBeenCalled();
});
