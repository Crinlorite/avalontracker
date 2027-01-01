// Avisos de Vigil: cada receptor admite lo que manda el bot para ese aviso y nada más.
import { it, expect, vi, beforeEach } from "vitest";
import { signBody } from "@/lib/hmac";

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn(async () => null) }, clan: { findUnique: vi.fn(async () => null), updateMany: vi.fn(async () => ({ count: 0 })) } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => null) }));
const SECRET = "secreto-de-prueba-0123456789";
process.env.VIGIL_BOT_SHARED_SECRET = SECRET;
beforeEach(() => vi.clearAllMocks());

const who = { guildId: "123456789012345678", discordId: "223456789012345678" };
const BODIES = {
  "role-change": { ...who, newRoleIds: ["323456789012345678"], oldRoleIds: [] },
  "member-leave": who,
  "guild-update": { guildId: who.guildId, newName: "Otro", newIcon: null },
} as const;
type Kind = keyof typeof BODIES;
const KINDS = Object.keys(BODIES) as Kind[];
async function send(to: Kind, body: object) {
  const raw = JSON.stringify({ ...body, timestamp: new Date().toISOString() });
  const { POST } = await import(`../../src/app/api/webhooks/vigil/${to}/route.ts`);
  return (await POST(new Request("http://t/x", { method: "POST", body: raw, headers: { "x-vigil-signature": signBody(raw, SECRET) } }))).status as number;
}

it.each(KINDS)("%s: entra el suyo", async (kind) => { expect(await send(kind, BODIES[kind])).toBe(200); });

it.each(KINDS.flatMap((to) => KINDS.filter((k) => k !== to).map((from) => [to, from] as const)))("%s no admite el de %s", async (to, from) => {
  expect(await send(to, BODIES[from])).toBeGreaterThanOrEqual(400);
  expect(db.user.findUnique).not.toHaveBeenCalled();
  expect(db.clan.updateMany).not.toHaveBeenCalled();
});
