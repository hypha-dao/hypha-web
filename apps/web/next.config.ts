import path from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import createWithVercelToolbar from '@vercel/toolbar/plugins/next';
import { routing } from '../../packages/i18n/src/routing';
import {
  isNextImageOptimizationDisabled,
  parseConfiguredImageHosts,
} from '../../packages/epics/src/common/optimize-remote-image';
import {
  WHITE_LABEL_HOST_CONFIG_ENV,
  parseWhiteLabelHostConfig,
} from './src/lib/white-label/config';
import {
  buildNoindexHeaderRule,
  buildStaleAliasRedirectRule,
} from './src/lib/non-canonical-hosts';
import { CLIENT_ICON_CSP } from './src/lib/auth-pages-csp';
import { questLegacyRedirects } from './src/lib/space-quest-legacy-redirect';

const IMAGE_HOSTS = parseConfiguredImageHosts(
  process.env.NEXT_PUBLIC_IMAGE_HOSTS,
);
/** One value for `images.unoptimized` and the client-inlined public env. */
const disableImageOptimization =
  process.env.NEXT_PUBLIC_DISABLE_IMAGE_OPTIMIZATION ||
  process.env.DISABLE_IMAGE_OPTIMIZATION ||
  '';
const LOCALES = routing.locales;

/**
 * Hostnames mapped to a Space (white-label host delivery). A config redirect
 * runs before middleware, so the root redirect below must skip these
 * hosts: their root is the Space, not the app entry. Read at build time, like
 * every env change on Vercel (it applies to a new deployment).
 */
const MAPPED_HOSTNAMES = [
  ...new Set(
    parseWhiteLabelHostConfig(process.env[WHITE_LABEL_HOST_CONFIG_ENV]).flatMap(
      (client) => client.hosts.map((h) => h.host.replace(/:[0-9]+$/, '')),
    ),
  ),
];
const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);
const NOT_MAPPED_HOST = MAPPED_HOSTNAMES.length
  ? [
      {
        type: 'host' as const,
        value: `(${MAPPED_HOSTNAMES.map(escapeRegExp).join('|')})`,
      },
    ]
  : undefined;

/**
 * Path prefixes the middleware matcher (src/middleware.ts) skips.
 * Keep in step with that matcher.
 */
const MIDDLEWARE_SKIPPED_PREFIXES = [
  '_matrix',
  'auth/client-icon/',
  'api/auth/',
  // Hosted MCP server (#2610): answers on its own host, no locale, no CSP, no white-label rules.
  'mcp',
  'placeholder',
  'icon',
  'brand',
  'onesignal',
  '.well-known',
  'geo',
  // Self-hosted third-party assets in public/ (#2563: MediaPipe WASM and model).
  'vendor/',
  // Built-in call background images in public/ (#2563).
  'call-backgrounds/',
  // Images of the hosted event pages in public/ (#3087).
  'event-pages/',
  '_next/static',
  '_next/image',
  'favicon.ico',
  // Crawler files (#2696): static files in public/, no function run.
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
].join('|');

// Keep in step with MCP_RESPONSE_HEADERS in src/lib/mcp/headers.ts
// (a contract test fails if they drift).
const MCP_CACHE_CONTROL = 'private, no-store';
const MCP_VARY = 'Authorization';

const withNextIntl = createNextIntlPlugin('../../packages/i18n/src/request.ts');

const nextConfig: NextConfig = {
  // Hosted event pages (#3087) are read from disk, so the function must carry them.
  outputFileTracingIncludes: {
    '/*/events/*': ['./src/event-pages/**/*.html'],
  },
  env: {
    NEXT_PUBLIC_DISABLE_IMAGE_OPTIMIZATION: disableImageOptimization,
    // The deployment's environment name for the browser (`browserEnvironment`
    // in core), so a page on a mapped host resolves the same Matrix records.
    NEXT_PUBLIC_VERCEL_ENV:
      process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.VERCEL_ENV || '',
  },
  // Load matrix-js-sdk from node_modules on the server so it is not duplicated
  // across server chunks (pairs with webpack resolve.alias below). See
  // .agents/references/domain/hypha-matrix-mapping.md.
  // Voice and video call (WebRTC): getUserMedia is not gated by CSP here; if a
  // strict Content-Security-Policy is added, allow TURN/STUN (connect-src) and
  // any recording/CDN origins. See docs/requirements/voice-video-call-phase-0-runbook.md
  // pdf-parse loads its bundled pdf.js by a computed path, which a server chunk
  // cannot resolve; it must stay a direct dependency of apps/web to be external.
  serverExternalPackages: ['matrix-js-sdk', 'pdf-parse'],
  // Unmatched URLs have no root layout once the app lives in the (main) route
  // group; render app/global-not-found.tsx for them instead.
  experimental: {
    // Reuse a screen from the last half minute. Dynamic pages are dropped
    // immediately by default, so opening Members again painted the skeleton.
    staleTimes: {
      dynamic: 30,
      static: 300,
    },
    globalNotFound: true,
    // An entry is matched against the import specifier exactly, so a package
    // imported only by a subpath needs that subpath here. Nothing imports
    // `@hypha-platform/core`: the index of its browser code is
    // `@hypha-platform/core/client`. An index that is not listed is bundled
    // whole wherever one name is imported from it, and a server file that
    // imports it makes every browser module it re-exports part of the first
    // load of that layout or page.
    optimizePackageImports: [
      '@hypha-platform/epics',
      '@hypha-platform/core/client',
      '@hypha-platform/ui',
      '@hypha-platform/ui/server',
      'lucide-react',
    ],
  },
  webpack: (config) => {
    // Single module path for matrix-js-sdk (require.resolve from apps/web needs
    // matrix-js-sdk as a direct dependency). Avoids "Multiple matrix-js-sdk
    // entrypoints detected!" when the SDK initializes from more than one bundle.
    // The SDK does not export `./package.json` from package.json "exports"; derive the
    // install root from the resolved entry (typically …/matrix-js-sdk/lib/…).
    const matrixEntry = require.resolve('matrix-js-sdk');
    const matrixRoot = path.resolve(path.dirname(matrixEntry), '..');
    config.resolve.alias = {
      ...config.resolve.alias,
      // pnpm: deep ESM subpaths (e.g. webrtc/callFeed.js) are not resolvable
      // from the epics source tree without a concrete file path. Used by
      // HumanChatPanelCallStage for CallFeed + CallFeedEvent.
      'matrix-js-sdk/lib/webrtc/callFeed': path.join(
        matrixRoot,
        'lib/webrtc/callFeed.js',
      ),
      'matrix-js-sdk/lib/webrtc/groupCallEventHandler': path.join(
        matrixRoot,
        'lib/webrtc/groupCallEventHandler.js',
      ),
      'matrix-js-sdk/lib/logger': path.join(matrixRoot, 'lib/logger.js'),
      'matrix-js-sdk': require.resolve('matrix-js-sdk'),
    };
    return config;
  },
  headers: async () => {
    return [
      // Previews, the bare preview host and `*.vercel.app`: not for indexing (#2696).
      buildNoindexHeaderRule(NOT_MAPPED_HOST),
      // `X-Frame-Options` / `frame-ancestors` are set per response in
      // src/middleware.ts (white-label `/embed` must not carry `DENY`). Paths
      // the middleware matcher skips keep the static rule: with
      // `globalNotFound` an unknown URL under them renders a framable HTML 404.
      {
        source: `/:path((?:${MIDDLEWARE_SKIPPED_PREFIXES}).*)`,
        headers: [{ key: 'X-Frame-Options', value: 'DENY' }],
      },
      // The sign-in and approval pages (`/auth/*`) get their policy from the middleware, with a
      // nonce per response (src/lib/auth-pages-middleware.ts). No rule here on purpose: one place
      // sends it. The app icon route serves only an image; the route sends the same value, but a
      // next.config header would replace it, so this rule keeps them equal.
      {
        source: '/auth/client-icon/:path+',
        headers: [{ key: 'Content-Security-Policy', value: CLIENT_ICON_CSP }],
      },
      {
        source: '/api/auth/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
      // Safety net for framework-built responses of the hosted MCP server (a 404 or a 405 the
      // framework answers itself); the route wrapper sets the same values on its own responses.
      {
        source: '/mcp',
        headers: [
          { key: 'Cache-Control', value: MCP_CACHE_CONTROL },
          { key: 'Vary', value: MCP_VARY },
        ],
      },
      {
        source: '/.well-known/oauth-protected-resource/mcp',
        headers: [
          { key: 'Cache-Control', value: MCP_CACHE_CONTROL },
          { key: 'Vary', value: MCP_VARY },
        ],
      },
      // The same for each channel's URL (K145): `/mcp/<slug>` and its metadata.
      {
        source: '/mcp/:channel',
        headers: [
          { key: 'Cache-Control', value: MCP_CACHE_CONTROL },
          { key: 'Vary', value: MCP_VARY },
        ],
      },
      {
        source: '/.well-known/oauth-protected-resource/mcp/:channel',
        headers: [
          { key: 'Cache-Control', value: MCP_CACHE_CONTROL },
          { key: 'Vary', value: MCP_VARY },
        ],
      },
      // Call background effect assets (#2563): paths carry the version, so cache for good.
      {
        source: '/vendor/mediapipe/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      // Built-in call background images (#2563): fixed names, so a day plus revalidation.
      {
        source: '/call-backgrounds/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
      {
        source: '/onesignal/:path*',
        headers: [
          {
            key: 'Service-Worker-Allowed',
            value: '/',
          },
        ],
      },
    ];
  },
  images: {
    // Next 16 allows only [75] by default. Keep every quality in use: 70 (D5, #2941),
    // 60 and 85 (canvas sampling, call background), 75 (accent).
    qualities: [60, 70, 75, 85],
    unoptimized: isNextImageOptimizationDisabled(disableImageOptimization),
    remotePatterns: [
      ...new Set([
        ...IMAGE_HOSTS,
        '*.ufs.sh',
        'ufs.sh',
        'utfs.io',
        '*.utfs.io',
        '*.uploadthing.com',
      ]),
    ]
      .filter(Boolean)
      .map((hostname) => ({
        protocol: 'https' as const,
        hostname,
      })),
  },
  redirects: async () => {
    return [
      // The stale Vercel alias moves to the canonical host, except the JWKS path
      // (Neon fetches it there and does not follow redirects). First, so the
      // root redirect below does not apply to this host (#2696).
      buildStaleAliasRedirectRule(NOT_MAPPED_HOST),
      // Do not redirect `/` to `/en` here: that ignored NEXT_LOCALE and always
      // opened English. next-intl middleware sends `/` to the remembered (or
      // negotiated) locale; `/{lang}` then picks last space vs Network.
      // The bare space URL lands on the overview tab. Next forwards the query string
      // (`?signal=`, `?msg=`, `?invite=`). Done here rather than with `redirect()` in a
      // `dho/[id]/page.tsx`: a page redirect stays in the layout's `children` slot after a soft
      // navigation and Next replays it on later router updates (#2575).
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id`,
        destination: '/:lang/dho/:id/overview',
        permanent: false,
      },
      // Compass used to live at /purpose, /context, and /north-star. Old links keep working.
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/purpose`,
        destination: '/:lang/dho/:id/compass',
        permanent: true,
      },
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/purpose/:path*`,
        destination: '/:lang/dho/:id/compass/:path*',
        permanent: true,
      },
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/context`,
        destination: '/:lang/dho/:id/compass',
        permanent: true,
      },
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/context/:path*`,
        destination: '/:lang/dho/:id/compass/:path*',
        permanent: true,
      },
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/north-star`,
        destination: '/:lang/dho/:id/compass',
        permanent: true,
      },
      {
        source: `/:lang(${LOCALES.join('|')})/dho/:id/north-star/:path*`,
        destination: '/:lang/dho/:id/compass/:path*',
        permanent: true,
      },
      // Quest details moved from /quests/<slug> to /quests/quest/<slug> so
      // shared @aside/[tab]/* drawers are not shadowed by [questSlug].
      ...questLegacyRedirects(LOCALES),
    ];
  },
  rewrites: async () => {
    return [
      // Inbound Matrix Application Service API (#2483). Dendrite's AS `url:` is set to
      // `<origin>` (no suffix); it appends the spec path `/_matrix/app/v1/...`. Next.js
      // private-folder convention (`_matrix`) rules out a literal app-router folder, and
      // the i18n/CSP middleware would otherwise intercept it (excluded in middleware.ts),
      // so map it onto a normal API route. Legacy unprefixed variant (`/_matrix/app/...`)
      // is not served — Dendrite uses the v1 path. Main hosts only: the matcher
      // skips `_matrix`, so a mapped host would otherwise reach it unchecked.
      {
        source: '/_matrix/app/v1/:path*',
        destination: '/api/matrix/appservice/:path*',
        missing: NOT_MAPPED_HOST,
      },
    ];
  },
};

const withVercelToolbar = createWithVercelToolbar();

export default withVercelToolbar(withNextIntl(nextConfig));
