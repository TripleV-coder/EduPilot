/**
 * EduPilot - Configuration optimisée pour la production
 * Inclut les optimisations de performance et de sécurité
 */

const { withSerwist } = require("@serwist/turbopack");

/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === "production";

const nextConfig = {
  // TypeScript strict — les erreurs de type bloquent le build
  typescript: {
    ignoreBuildErrors: false,
  },
  // Turbopack config (vide pour accepter config webpack existante)
  turbopack: {},
  // ─────────────────────────────────────────────────────────────
  // BUILD & DEPLOYMENT
  // ─────────────────────────────────────────────────────────────
  
  // Mode standalone pour Docker
  output: "standalone",
  
  // Strict mode pour détecter les problèmes
  reactStrictMode: true,

  // Lecture et écriture des modèles de bulletin (ADR-0016) : paquets natifs ou WebAssembly
  // chargés tels quels (jamais regroupés), avec leurs données (polices, langue française).
  serverExternalPackages: ["pdfjs-dist", "pdf-lib", "@pdf-lib/fontkit", "tesseract.js", "tesseract.js-core", "@tesseract.js-data/fra", "@napi-rs/canvas", "sharp"],
  outputFileTracingIncludes: {
    "/api/bulletins/**": [
      "./node_modules/pdfjs-dist/standard_fonts/**",
      "./node_modules/pdfjs-dist/legacy/build/**",
      "./node_modules/tesseract.js/src/**",
      "./node_modules/tesseract.js/package.json",
      "./node_modules/bmp-js/**",
      "./node_modules/idb-keyval/**",
      "./node_modules/is-url/**",
      "./node_modules/node-fetch/**",
      "./node_modules/regenerator-runtime/**",
      "./node_modules/wasm-feature-detect/**",
      "./node_modules/zlibjs/**",
      "./node_modules/pdf-lib/**",
      "./node_modules/@pdf-lib/**",
      "./node_modules/pako/**",
      "./node_modules/tslib/**",
      "./node_modules/qrcode/**",
      "./node_modules/tesseract.js-core/**",
      "./node_modules/@tesseract.js-data/fra/package.json",
      "./node_modules/@tesseract.js-data/fra/4.0.0_best_int/**",
      "./node_modules/@napi-rs/canvas*/**",
      "./node_modules/sharp/**",
      "./node_modules/@img/**",
    ],
  },
  
  // Note: swcMinify est maintenant activé par défaut dans Next.js 16+

  // ─────────────────────────────────────────────────────────────
  // OPTIMISATION DES PERFORMANCES
  // ─────────────────────────────────────────────────────────────
  
  // Compression
  compress: true,
  
  // Optimisation des polyfills
  experimental: {
    // Server Actions
    serverActions: {
      bodySizeLimit: '10mb',
    },
    // Optimistic Client Cache
    optimisticClientCache: true,
    // Turbopack en dev (Next.js 15+)
    // turbotrace: {},
  },

  // PoweredBy header supprimé pour la sécurité
  poweredByHeader: false,

  // ─────────────────────────────────────────────────────────────
  // IMAGES OPTIMIZATION
  // ─────────────────────────────────────────────────────────────
  
  images: {
    // Domaines autorisés
    // Aucune image distante : logos et photos sont téléversés sur EduPilot
    // (/api/uploads) ou en data:. L'ancien « *.amazonaws.com » faisait de
    // l'optimiseur d'images un relais ouvert vers tout hôte AWS (et aucun
    // stockage S3, Cloudinary ou connexion Google/GitHub n'existe). Ajouter
    // ici l'hôte EXACT d'un futur stockage, jamais un joker.
    remotePatterns: [],
    // Formats modernes
    formats: ["image/avif", "image/webp"],
    // Tailles prédéfinies pour optimisation
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    // Cache
    minimumCacheTTL: 60 * 60 * 24 * 365, // 1 an
  },

  // ─────────────────────────────────────────────────────────────
  // HEADERS DE SÉCURITÉ
  // ─────────────────────────────────────────────────────────────
  
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Protection XSS
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // L2 (audit) : X-XSS-Protection retiré. L'en-tête est obsolète (aucun
          // navigateur à jour ne l'implémente) et son filtre, dans les versions
          // qui le lisaient encore, ouvrait lui-même des fuites de données.
          // La protection réelle vient de la CSP noncée (src/proxy.ts).
          
          // Referrer Policy
          { 
            key: "Referrer-Policy", 
            value: "strict-origin-when-cross-origin" 
          },
          
          // Content-Security-Policy : gérée par le middleware (src/proxy.ts) avec
          // un nonce par requête (script-src 'nonce-…' 'strict-dynamic', sans
          // 'unsafe-inline'). Requiert le rendu dynamique (force-dynamic du
          // layout racine). Ne PAS réintroduire de CSP statique sur les scripts
          // ici : elle imposerait un script-src sans nonce et casserait
          // l'hydratation de Next.
          
          // Permissions Policy
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
          },
          
          // HSTS (production uniquement)
          ...(isProd ? [{
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          }] : []),
        ],
      },
      // Cache statique agressif
      {
        source: "/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      // Cache pour les assets Next.js
      {
        source: "/_next/static/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
    ];
  },

  // ─────────────────────────────────────────────────────────────
  // REDIRECTIONS
  // ─────────────────────────────────────────────────────────────
  
  async redirects() {
    return [
      {
        source: "/home",
        destination: "/dashboard",
        permanent: true,
      },
      {
        source: "/dashboard/cafeteria",
        destination: "/dashboard/canteen",
        permanent: true,
      },
      {
        source: "/dashboard/staff",
        destination: "/dashboard/users",
        permanent: true,
      },
      {
        source: "/dashboard/health",
        destination: "/dashboard/medical",
        permanent: true,
      },
      {
        source: "/dashboard/schedules",
        destination: "/dashboard/schedule",
        permanent: true,
      },
      {
        source: "/dashboard/ai-assistant",
        destination: "/dashboard/ai",
        permanent: true,
      },
    ];
  },

  // ─────────────────────────────────────────────────────────────
  // WEBPACK CUSTOM CONFIG
  // ─────────────────────────────────────────────────────────────
  
  webpack: (config, { isServer }) => {
    // Optimisation du bundle
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }

    // Ignorer les source maps en production
    if (isProd) {
      config.devtool = false;
    }

    return config;
  },

  // ─────────────────────────────────────────────────────────────
  // LOGGING & MONITORING
  // ─────────────────────────────────────────────────────────────
};

// ─────────────────────────────────────────────────────────────
// PWA (Serwist, mode Turbopack) — le worker est compilé à la volée
// par le route handler app/serwist/[path]/route.ts et servi en /serwist/sw.js
// ─────────────────────────────────────────────────────────────

module.exports = withSerwist(nextConfig);