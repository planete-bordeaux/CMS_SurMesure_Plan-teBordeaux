import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
// Adresse publique (Railway la déduit de son domaine si APP_URL n'est pas fournie).
const appUrl = process.env.APP_URL ?? (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");

// En-têtes de sécurité statiques. La CSP (avec nonce) est posée par le middleware.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Micro : CMS seulement (dictée de la fenêtre Claude) ; jamais pour l'aperçu ni un cadre tiers.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isProd && appUrl.startsWith("https://")
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  // Build hors synchronisation iCloud (suffixe .nosync) ; dossier séparé pour les tests de bout en bout.
  // Sur Vercel, dossier standard.
  distDir: process.env.NEXT_DIST_DIR ?? (process.env.VERCEL ? ".next" : ".next.nosync"),
  // Le script d'aperçu est lu à l'exécution par /apercu : il doit accompagner la fonction serveur.
  outputFileTracingIncludes: { "/apercu/[token]/[[...path]]": ["./public/triaina-preview.js"] },
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  // Modules natifs ou Node-only : jamais empaquetés par le bundler.
  serverExternalPackages: ["@libsql/client", "libsql"],
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
  },
  async headers() {
    return [
      // L'aperçu visuel (/apercu) pose ses propres en-têtes : il doit pouvoir s'afficher dans le CMS.
      { source: "/:path((?!apercu/).*)", headers: securityHeaders },
      {
        source: "/triaina-preview.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
};

export default nextConfig;
