import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    // Solo lo que se pinta: avatares (el listado de miembros los pide a 64) e iconos de servidor.
    remotePatterns: [
      { protocol: "https", hostname: "cdn.discordapp.com", port: "", pathname: "/avatars/*/*", search: "" },
      { protocol: "https", hostname: "cdn.discordapp.com", port: "", pathname: "/avatars/*/*", search: "?size=64" },
      { protocol: "https", hostname: "cdn.discordapp.com", port: "", pathname: "/embed/avatars/*", search: "" },
      { protocol: "https", hostname: "cdn.discordapp.com", port: "", pathname: "/icons/*/*", search: "" },
    ],
  },
  async headers() {
    // CSP intencionadamente permisivo en script-src/style-src ('unsafe-inline')
    // porque Next App Router requiere inline para hidratación. Cierra cargas
    // externas no autorizadas (img/connect/frame) que es donde se cuelan los
    // ataques más comunes (image beacons, exfil de datos vía fetch).
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://cdn.discordapp.com",
      "font-src 'self' data:",
      "connect-src 'self' https://discord.com https://discordapp.com",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "base-uri 'self'",
      "object-src 'none'",
    ].join("; ");

    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Permissions-Policy: deshabilitamos sensores tradicionales +
          // todas las features Privacy Sandbox (browsing-topics,
          // attribution-reporting, etc.) que algunos proxies/CDNs
          // habilitan por defecto. La app no usa publicidad ni tracking
          // cross-site. Brave/Firefox tirarán "Unrecognized feature"
          // warnings en consola para algunas — son de los browsers que
          // no implementan ese feature, no se pueden silenciar desde
          // server (las features no existen en esos browsers, así que
          // la directiva es literalmente "unrecognized").
          { key: "Permissions-Policy", value: [
            "camera=()",
            "microphone=()",
            "geolocation=()",
            "interest-cohort=()",
            "browsing-topics=()",
            "attribution-reporting=()",
            "run-ad-auction=()",
            "join-ad-interest-group=()",
            "private-state-token-issuance=()",
            "private-state-token-redemption=()",
            "private-aggregation=()",
          ].join(", ") },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
        ],
      },
    ];
  },
};

export default nextConfig;
