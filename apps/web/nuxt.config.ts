import { fileURLToPath } from 'node:url';
import { defineNuxtConfig } from 'nuxt/config';

/**
 * SSR + Nitro API, deployed as one unit to Cloudflare Pages.
 *
 * The old cPanel-era setup forced `ssr: false` + a static SPA build to dodge
 * Passenger/ESM issues. That constraint is gone — Cloudflare Pages runs Nitro
 * natively (nitro preset 'cloudflare_pages'), so the frontend and the API
 * (`server/api/**`) deploy together with normal SSR. See docs/ARCHITECTURE.md §1.
 */
export default defineNuxtConfig({
  ssr: true,

  app: {
    head: {
      title: 'LinkOps',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        // Internal tool — keep it out of indexes entirely.
        { name: 'robots', content: 'noindex, nofollow' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/brand/anchorhat-mark.png' },
      ],
    },
  },

  nitro: {
    preset: process.env.NITRO_PRESET || 'cloudflare_pages',
    // pg (server/utils/db.ts) needs Node's net/tls/crypto — Workers only provides these
    // under nodejs_compat. See deploy/README.md for the Hyperdrive note this pairs with.
    cloudflare: { nodeCompat: true },
    // pg's optional native binding is dead code here (wrapped in try/catch, and we don't
    // install pg-native) but Rollup still tries to statically resolve the require() —
    // alias it to a no-op so the build doesn't fail trying to bundle a module that never
    // actually loads.
    alias: {
      'pg-native': fileURLToPath(new URL('./server/stubs/empty.mjs', import.meta.url)),
    },
  },

  css: ['~/assets/css/main.css'],

  runtimeConfig: {
    // Server-only — never exposed to the client. Read by server/utils/db.ts.
    dbHost: process.env.DB_HOST || 'localhost',
    dbPort: process.env.DB_PORT || '5432',
    dbName: process.env.DB_NAME || 'anchorhat_linkops',
    dbUser: process.env.DB_USER || 'anchorhat',
    dbPassword: process.env.DB_PASSWORD || '',
    jwtSecret: process.env.JWT_SECRET || '',
    // Auth-side transactional mail (signup verification, password reset) — read by
    // server/utils/mail.ts. Empty brevoApiKey falls back to a console-log transport.
    brevoApiKey: process.env.BREVO_API_KEY || '',
    brevoSenderEmail: process.env.BREVO_SENDER_EMAIL || 'noreply@anchorhat.com',
    brevoSenderName: process.env.BREVO_SENDER_NAME || 'Anchor Hat',
    public: {
      apiBase: process.env.NUXT_PUBLIC_API_BASE || '/api/v1',
    },
  },

  modules: ['@pinia/nuxt'],

  typescript: { strict: true, typeCheck: false },

  vite: {
    build: {
      // Backlink tables are large; splitting keeps the initial bundle small.
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks: {
            charts: ['echarts'],
            tables: ['@tanstack/vue-table'],
          },
        },
      },
    },
  },

  compatibilityDate: '2025-01-01',
});
