import { describe, expect, it } from "vitest";
import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import nextConfig from "../../next.config";

const accepts = (url: string) => hasRemoteMatch([], [...(nextConfig.images?.remotePatterns ?? [])], new URL(url));
const CDN = "https://cdn.discordapp.com";
const HASH = "0123456789abcdef0123456789abcdef";

describe("imágenes de fuera", () => {
  it.each([
    `${CDN}/avatars/123456789012345678/${HASH}.png`,
    `${CDN}/avatars/123456789012345678/a_${HASH}.gif`,
    `${CDN}/avatars/123456789012345678/${HASH}.png?size=64`,
    `${CDN}/embed/avatars/3.png`,
    `${CDN}/icons/123456789012345678/${HASH}.png`,
  ])("se muestra %s", (url) => expect(accepts(url)).toBe(true));

  it.each([
    `${CDN}/attachments/1/2/x.png`,
    `${CDN}/avatars/1/2/x.png`,
    `${CDN}/emojis/1.png`,
    `${CDN}/icons/1/x.png?size=4096`,
    `http://cdn.discordapp.com/embed/avatars/3.png`,
    `https://example.com/avatars/1/x.png`,
  ])("no se acepta %s", (url) => expect(accepts(url)).toBe(false));
});
