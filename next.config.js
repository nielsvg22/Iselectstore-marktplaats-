/** @type {import('next').NextConfig} */
const nextConfig = {
  // iSelectPay-testtak diagnose: schakelt webpack's eigen interne
  // resolve-cache uit. Op de Coolify-testserver faalde de productiebuild
  // consistent met willekeurig ogende "Module not found"-fouten voor
  // bestanden die aantoonbaar bestaan — geheugen, schijfruimte, Node-versie,
  // ulimits, overlay-timing en build-parallellisme zijn stuk voor stuk
  // uitgesloten als oorzaak via directe tests. Dit is een bekende workaround
  // voor dit type intermitterende resolutiefout in grote Next.js-builds.
  webpack: (config) => {
    config.cache = false;
    if (config.resolve) config.resolve.unsafeCache = false;
    return config;
  },
  // Without this, the browser refuses to let Shopify Admin iframe /admin/**
  // (no explicit frame-ancestors = treated as deny by modern browsers once
  // X-Frame-Options or CSP is expected), so every click "breaks out" of the
  // embedded admin into a bare top-level tab on this Vercel domain instead
  // of staying inside Shopify — this is what makes that happen.
  async headers() {
    return [
      {
        source: "/admin/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors https://admin.shopify.com https://*.myshopify.com;",
          },
        ],
      },
    ];
  },
  experimental: {
    // iSelectPay-testtak diagnose: forceert single-threaded compilatie.
    // Op de Coolify-testserver (12 vCPU's) faalde de build consistent met
    // willekeurig ogende "Module not found"-fouten voor bestanden die
    // aantoonbaar bestaan — geheugen, schijfruimte, Node-versie, ulimits en
    // overlay-timing zijn stuk voor stuk uitgesloten als oorzaak. Dit is het
    // bekende patroon van een race condition in Next.js' parallelle
    // webpack-workers, die juist ERGER wordt met meer CPU-kernen.
    workerThreads: false,
    cpus: 1,
    serverActions: { allowedOrigins: ["*"] },
    // @napi-rs/canvas ships a native .node binary — must stay external to
    // webpack (which can't parse it) rather than bundled. playwright is kept
    // external too: it ships browser binaries and must only ever load
    // server-side (lib/marktplaats/browserTest/*), never in a client bundle.
    serverComponentsExternalPackages: ["@napi-rs/canvas", "playwright", "playwright-core"],
    // Ensures the bundled sticker font (read via fs in lib/soldImage/overlay.ts)
    // is actually included in the serverless function output — Next's
    // automatic file tracing can miss assets loaded relative to __dirname
    // once a route is bundled into a single file.
    outputFileTracingIncludes: {
      "/api/webhooks/products-update": ["./lib/soldImage/assets/**", "./lib/watermark/assets/**"],
      "/api/webhooks/products-create": ["./lib/watermark/assets/**"],
      "/api/cron/sold-images": ["./lib/soldImage/assets/**"],
      "/api/cron/daily": ["./lib/soldImage/assets/**"],
    },
  },
};

module.exports = nextConfig;
