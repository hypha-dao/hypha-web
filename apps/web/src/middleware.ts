import { NextResponse, type NextRequest } from 'next/server';
import { middleware as i18nMiddleware, routing } from '@hypha-platform/i18n';
import { LOCALE_COOKIE_MAX_AGE } from '@hypha-platform/i18n/locale-cookie';
import {
  cspImageSrcSources,
  cspMediaSrcSources,
  matrixHomeserverOrigin,
  parseCspImageHosts,
} from '@hypha-platform/core/csp';
import { matrixTurnConnectSourcesFromEnv } from './lib/matrix-connect-src';
import { authPagesResponse, isAuthPagePath } from './lib/auth-pages-middleware';
import { oauthReturnForwardTarget } from './lib/oauth-return-route';
import {
  API_PREFIX,
  DENY_FRAMING,
  HOST_FRAMING,
  INTERNAL_NOT_FOUND_PATH,
  WL_AUTH_HEADER,
  WL_CLIENT_HEADER,
  WL_DETAIL_VIEW_HEADER,
  WL_UNSUPPORTED_ACTIONS_HEADER,
  WL_CLIENT_PARAM,
  WL_CREATE_ACTIONS_HEADER,
  WL_AGENT_REPLIES_HEADER,
  WL_CALLS_HEADER,
  WL_CALL_RECORDING_HEADER,
  WL_TABS_HEADER,
  WL_LANDING_HEADER,
  WL_LOCALE_COOKIE,
  WL_MODE_HEADER,
  WL_NOT_FOUND_HEADER,
  WL_SPACE_HEADER,
  apiRequestHeaders,
  embedFraming,
  getWhiteLabelConfig,
  isMappedHost,
  localeForPath,
  resolve,
  privyHostOrigins,
  serializeAuthConfig,
  serializeCreateActions,
  serializeTabs,
  stripWhiteLabelHeaders,
  withPrivyHostOrigins,
  type FramingPolicy,
} from './lib/white-label';

/** Header next-intl reads to pick the request locale. */
const INTL_LOCALE_HEADER = 'X-NEXT-INTL-LOCALE';

const IMAGE_HOSTS = parseCspImageHosts(process.env.NEXT_PUBLIC_IMAGE_HOSTS);
const CONNECT_SOURCES =
  process.env.NEXT_PUBLIC_CONNECT_SOURCES?.split(', ') ?? [];

/**
 * UploadThing file CDN (subdomain per app, e.g. `*.ufs.sh`).
 * - frame-src / child-src: embedded viewers
 * - connect-src: PDF.js `getDocument({ url })` fetch, UploadThing client XHR/fetch
 * - object-src: `<object type="application/pdf">` fallback when canvas render fails
 */
const UPLOADTHING_UFS_HOST = 'https://*.ufs.sh';
/** Older UploadThing links use utfs.io. PDF iframes need them in frame-src. */
const UPLOADTHING_FILE_HOSTS = `${UPLOADTHING_UFS_HOST} https://utfs.io https://*.utfs.io`;
/**
 * UploadThing v7 uploads go to a region-prefixed ingest host
 * (`<region>.ingest.uploadthing.com`), which is distinct from the `*.ufs.sh`
 * serving CDN. Without it in `connect-src`, the upload PUT is blocked by CSP and
 * the client hangs (e.g. "Uploading token icon..." never completes). Hardcoded
 * (like `*.ufs.sh`) so uploads work regardless of per-env `NEXT_PUBLIC_CONNECT_SOURCES`.
 */
const UPLOADTHING_INGEST_HOST = 'https://*.ingest.uploadthing.com';

/** Signal videos pasted as a YouTube or Vimeo link. `frame-src` blocks the embed otherwise. */
const SIGNAL_VIDEO_FRAME_HOSTS =
  'https://www.youtube-nocookie.com https://www.youtube.com https://player.vimeo.com';
/** Still frames shown before play. Without these, the card stays a black box. */
const SIGNAL_VIDEO_POSTER_HOSTS =
  'https://i.ytimg.com https://img.youtube.com https://i.vimeocdn.com';

/** OpenAI Realtime API (WebRTC / client secrets) — onboarding voice discovery Phase 2. */
const OPENAI_REALTIME_CONNECT_SOURCES =
  'https://api.openai.com wss://api.openai.com';

/** Origin of `NEXT_PUBLIC_MATRIX_HOMESERVER_URL` for CSP (timeline MXC → HTTP). */
function matrixHomeserverImgSrc(): string {
  return matrixHomeserverOrigin(process.env.NEXT_PUBLIC_MATRIX_HOMESERVER_URL);
}

function applyCsp(
  response: NextResponse,
  request: NextRequest,
  framing: FramingPolicy = DENY_FRAMING,
  /** Extra Privy origins of a mapped host (its own cookie host), exact, per request. */
  extraPrivyOrigins: readonly string[] = [],
): NextResponse {
  if (
    process.env.NODE_ENV === 'development' &&
    process.env.ENABLE_LOCALHOST_CSP !== 'true'
  ) {
    // Local dev has no CSP, but a framed response still carries its allowlist.
    if (framing.frameAncestors !== DENY_FRAMING.frameAncestors) {
      response.headers.set(
        'Content-Security-Policy',
        `frame-ancestors ${framing.frameAncestors};`,
      );
    }
    return response;
  }

  const matrixImg = matrixHomeserverImgSrc();
  const imageSrc = cspImageSrcSources({
    imageHosts: IMAGE_HOSTS,
    matrixOrigin: matrixImg,
  }).join(' ');
  /**
   * `<video>` / `<audio>` use `media-src`; if unset, `default-src` blocks
   * cross-origin Matrix clips. The signal composer checks video links against
   * this same list.
   */
  const mediaSrc = cspMediaSrcSources({
    imageHosts: IMAGE_HOSTS,
    matrixOrigin: matrixImg,
  }).join(' ');
  const localChainRpc =
    process.env.NODE_ENV !== 'production'
      ? [
          'http://127.0.0.1:8545',
          'http://localhost:8545',
          'ws://127.0.0.1:8545',
          'ws://localhost:8545',
        ].join(' ')
      : '';

  const connectSrc = [
    ...CONNECT_SOURCES,
    ...matrixTurnConnectSourcesFromEnv(),
    OPENAI_REALTIME_CONNECT_SOURCES,
    'https://www.googleapis.com',
    'https://oauth2.googleapis.com',
    'https://content.googleapis.com',
    UPLOADTHING_UFS_HOST,
    'https://utfs.io',
    'https://*.utfs.io',
    UPLOADTHING_INGEST_HOST,
    process.env.NEXT_PUBLIC_RPC_URL ?? '',
    process.env.NEXT_PUBLIC_MATRIX_HOMESERVER_URL ?? '',
    localChainRpc,
  ]
    .filter(Boolean)
    .join(' ');

  const enableUnsafeScripts = "'unsafe-inline' 'unsafe-eval'";
  const cspHeaderValue =
    [
      "default-src 'self'",
      `script-src 'self' ${enableUnsafeScripts} https://challenges.cloudflare.com https://cdn.onesignal.com https://api.onesignal.com https://vercel.live https://apis.google.com https://accounts.google.com`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://onesignal.com",
      `img-src ${imageSrc} ${SIGNAL_VIDEO_POSTER_HOSTS}`,
      `media-src ${mediaSrc}`,
      "font-src 'self' https://fonts.gstatic.com https://vercel.live",
      // Allow PDF previews for Space Memory (UploadThing URLs); 'none' blocks <object> and triggers console CSP noise.
      `object-src 'self' blob: ${UPLOADTHING_FILE_HOSTS}`,
      "base-uri 'self'",
      "form-action 'self' https://auth.privy.io https://privy.hypha.earth https://accounts.google.com",
      `frame-ancestors ${framing.frameAncestors}`,
      `child-src https://auth.privy.io https://privy.hypha.earth https://verify.walletconnect.com https://verify.walletconnect.org ${SIGNAL_VIDEO_FRAME_HOSTS} ${UPLOADTHING_FILE_HOSTS}`,
      `frame-src https://auth.privy.io https://privy.hypha.earth https://verify.walletconnect.com https://verify.walletconnect.org https://challenges.cloudflare.com https://vercel.live https://docs.google.com https://drive.google.com ${SIGNAL_VIDEO_FRAME_HOSTS} ${UPLOADTHING_FILE_HOSTS}`,
      `connect-src 'self' ${connectSrc}`,
      // pdf.js may spawn workers from blob URLs in some builds
      "worker-src 'self' blob:",
      "manifest-src 'self'",
    ].join(';') + ';';

  response.headers.set(
    'Content-Security-Policy',
    withPrivyHostOrigins(cspHeaderValue, extraPrivyOrigins),
  );
  response.headers.set(
    'Permissions-Policy',
    'camera=(self), microphone=(self), display-capture=(self)',
  );

  return response;
}

/**
 * Framing is set per response (it used to be a static rule in next.config):
 * the main app, unknown hosts and the internal tree get `DENY`; `/embed` gets
 * none and relies on CSP `frame-ancestors` for its Space's origins.
 */
function applyFramingHeaders(
  response: NextResponse,
  framing: FramingPolicy,
): NextResponse {
  if (framing.xFrameOptions) {
    response.headers.set('X-Frame-Options', framing.xFrameOptions);
  } else {
    response.headers.delete('X-Frame-Options');
  }
  return response;
}

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  // Authorization server pages: their own policy, before any locale or white-label handling.
  if (isAuthPagePath(pathname)) return authPagesResponse(request);
  const isApi =
    pathname === `/${API_PREFIX}` || pathname.startsWith(`/${API_PREFIX}/`);
  const host = request.headers.get('host');
  const config = getWhiteLabelConfig();

  // White label: the resolver decides, this function only applies it.
  const whiteLabelOptions = {
    locales: routing.locales,
    defaultLocale: routing.defaultLocale,
    acceptLanguage: request.headers.get('accept-language'),
    localeCookie: request.cookies.get(WL_LOCALE_COOKIE)?.value ?? null,
    method: request.method,
    clientParam: request.nextUrl.searchParams.get(WL_CLIENT_PARAM),
    referer: request.headers.get('referer'),
  };
  const decision = resolve(host, pathname, config, whiteLabelOptions);

  if (decision.kind === 'api-allow') {
    // A read a mapped host may call: the route runs, and learns the host's
    // Space from the header (inbound copies dropped first).
    return NextResponse.next({
      request: {
        headers: apiRequestHeaders(request.headers, decision.spaceSlug, {
          agentReplies: decision.agentReplies === true,
          calls: decision.calls === true,
          callRecording: decision.callRecording === true,
        }),
      },
    });
  }

  if (decision.kind === 'rewrite') {
    const headers = stripWhiteLabelHeaders(request.headers);
    headers.set(WL_SPACE_HEADER, decision.spaceSlug);
    headers.set(WL_MODE_HEADER, decision.mode);
    headers.set(INTL_LOCALE_HEADER, decision.locale);
    headers.set(WL_DETAIL_VIEW_HEADER, decision.detailView);
    headers.set(WL_UNSUPPORTED_ACTIONS_HEADER, decision.unsupportedActions);
    headers.set(
      WL_CREATE_ACTIONS_HEADER,
      serializeCreateActions(decision.createActions),
    );
    if (decision.tabs)
      headers.set(WL_TABS_HEADER, serializeTabs(decision.tabs));
    if (decision.landing) headers.set(WL_LANDING_HEADER, '1');
    if (decision.mode === 'embed' && decision.clientId) {
      headers.set(WL_CLIENT_HEADER, decision.clientId);
    }
    if (decision.mode === 'host') {
      headers.set(WL_CLIENT_HEADER, decision.clientId);
      if (decision.agentReplies) headers.set(WL_AGENT_REPLIES_HEADER, 'on');
      if (decision.calls) headers.set(WL_CALLS_HEADER, 'on');
      if (decision.callRecording) headers.set(WL_CALL_RECORDING_HEADER, 'on');
      if (decision.authConfig) {
        headers.set(WL_AUTH_HEADER, serializeAuthConfig(decision.authConfig));
      }
    }
    const url = request.nextUrl.clone();
    url.pathname = decision.pathname;
    const framing =
      decision.mode === 'host'
        ? HOST_FRAMING
        : embedFraming(decision.framingOrigins);
    const rewrite = NextResponse.rewrite(url, { request: { headers } });
    // The locale may come from Accept-Language or the saved-language cookie:
    // caches must not share it. The frame also varies on Referer (client guess).
    rewrite.headers.append(
      'Vary',
      decision.mode === 'host'
        ? 'Accept-Language, Cookie'
        : 'Accept-Language, Cookie, Referer',
    );
    if (
      decision.mode === 'host' &&
      decision.localeFromPath &&
      whiteLabelOptions.localeCookie !== decision.locale
    ) {
      // First party on a host: remember the language the visitor chose.
      rewrite.cookies.set(WL_LOCALE_COOKIE, decision.locale, {
        path: '/',
        sameSite: 'lax',
        secure: request.nextUrl.protocol === 'https:',
        maxAge: LOCALE_COOKIE_MAX_AGE,
      });
    }
    return applyFramingHeaders(
      applyCsp(
        rewrite,
        request,
        framing,
        decision.mode === 'host' ? privyHostOrigins(decision.authConfig) : [],
      ),
      framing,
    );
  }

  if (decision.kind === 'not-found') {
    // A write to a page of a read-only delivery (a Server Action POST):
    // refused, no page, no body.
    if (decision.reason === 'method-not-allowed') {
      return new NextResponse(null, {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    }
    // An API path is answered here: no page, no body.
    if (isApi) {
      return new NextResponse(null, {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    // Unmatched internal path plus a marker: global-not-found renders the bare shell.
    const headers = stripWhiteLabelHeaders(request.headers);
    headers.set(WL_NOT_FOUND_HEADER, '1');
    headers.set(
      INTL_LOCALE_HEADER,
      localeForPath(pathname, whiteLabelOptions, isMappedHost(config, host)),
    );
    const url = request.nextUrl.clone();
    url.pathname = INTERNAL_NOT_FOUND_PATH;
    url.search = '';
    return applyFramingHeaders(
      applyCsp(NextResponse.rewrite(url, { request: { headers } }), request),
      DENY_FRAMING,
    );
  }

  // Main host (or feature off): `/api` behaves as before the matcher included
  // it, except that the internal white-label headers are dropped so a caller
  // can never smuggle them to a route (and none is set: no Space header means
  // "main app").
  if (isApi) {
    return NextResponse.next({
      request: { headers: apiRequestHeaders(request.headers) },
    });
  }

  // A sign-in coming back from a provider: completed on a page that loads
  // Privy and nothing of the app (lib/oauth-return-route.ts). Main host only;
  // anything this does not forward is answered below, as before.
  const oauthReturnTarget = oauthReturnForwardTarget({
    method: request.method,
    pathname,
    search: request.nextUrl.search,
    cookieNames: request.cookies.getAll().map((cookie) => cookie.name),
  });
  if (oauthReturnTarget) {
    const target = request.nextUrl.clone();
    const query = oauthReturnTarget.indexOf('?');
    target.pathname = oauthReturnTarget.slice(0, query);
    target.search = oauthReturnTarget.slice(query);
    const forward = NextResponse.redirect(target, 307);
    forward.headers.set('Cache-Control', 'no-store');
    return applyFramingHeaders(forward, DENY_FRAMING);
  }

  const response = i18nMiddleware(request);

  if (response.status === 301 || response.status === 302) {
    return applyFramingHeaders(response, DENY_FRAMING);
  }

  return applyFramingHeaders(applyCsp(response, request), DENY_FRAMING);
}

export const config = {
  matcher: [
    // `/api` is included so a mapped host can be narrowed (allowlist in
    // lib/white-label); on the main host the middleware returns `next()` for it.
    // `_matrix` — inbound Matrix Application Service transaction pushes (#2483).
    // Rewritten in next.config to /api/matrix/appservice; must skip i18n + CSP here.
    // `auth/client-icon/` — the app icon route (#2610): it sends its own policy. The other
    // authorization server pages (`/auth/*`) run the middleware for their policy and nonce only
    // (src/lib/auth-pages-middleware.ts): own layout, no locale prefix.
    // `api/auth/` — authorization server protocol endpoints (#2608): the handler answers 404 on any host
    // but its own, and the white-label host check must not 404 them on the AS host.
    // `mcp` — hosted MCP server (#2610): own host, no locale prefix, no CSP; the route answers 404
    // on any other host. Keep in step with MIDDLEWARE_SKIPPED_PREFIXES in next.config.ts.
    // `robots.txt`, `sitemap.xml`, `llms.txt` — static files in public/ (#2696): served from the CDN
    // with no function run; without this they are redirected to /<locale>/... and end in a 404.
    // `vendor/` — self-hosted third-party assets in public/ (#2563: MediaPipe WASM and model).
    // `call-backgrounds/` — built-in call background images in public/ (#2563).
    // `event-pages/` — images of the hosted event pages in public/ (#3087).
    '/((?!_matrix|auth/client-icon/|api/auth/|mcp|placeholder|icon|brand|onesignal|.well-known|geo|vendor/|call-backgrounds/|event-pages/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|llms.txt).*)',
  ],
};
