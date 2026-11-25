// Next.js config for web (docs/04-lld/web.md §2). Server-only packages that use Node APIs are required natively.
import type { NextConfig } from 'next';

// Local development: the root .env.local (`pnpm db:env`) holds WEB_DATABASE_URL / WEB_CRON_SECRET; Next.js itself
// reads services/web/.env.local (`pnpm env:local`). Variables already set win.
try {
  process.loadEnvFile(new URL('../../.env.local', import.meta.url));
} catch {
  /* not present (CI, Vercel) */
}

// Container image (AWS ECS, CR-018): a self-contained server bundle traced from the monorepo root. Vercel builds
// without it.
const standalone = process.env['NEXT_OUTPUT'] === 'standalone';

const config: NextConfig = {
  ...(standalone
    ? { output: 'standalone' as const, outputFileTracingRoot: new URL('../../', import.meta.url).pathname }
    : {}),
  // Local sign-in only works on 127.0.0.1 (Supabase redirect allow-list), so the dev server must serve its HMR socket
  // and dev assets to that origin too; without this the page never hydrates and nothing is clickable.
  allowedDevOrigins: ['127.0.0.1'],
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['pg', 'pino', 'kysely', '@opentelemetry/api', '@opentelemetry/sdk-node'],
  typescript: { tsconfigPath: './tsconfig.json' },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default config;
