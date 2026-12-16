// Imported by next.config.ts, so only relative imports (no path aliases).
import { UPLOADTHING_MEDIA_SOURCES } from '../../../../packages/core/src/common/csp-media-src';

/**
 * The sign-in provider (Privy): its own domain and our custom domain for it. The sign-in window
 * runs in a frame from one of them and the page calls them.
 */
export const SIGN_IN_PROVIDER_ORIGINS = [
  'https://auth.privy.io',
  'https://privy.hypha.earth',
] as const;

/**
 * Images the sign-in window shows, found by opening it locally with this policy on:
 * the Hypha logo set in the Privy dashboard (on hypha.earth) and the wallet logos (WalletConnect).
 */
export const SIGN_IN_IMAGE_SOURCES = [
  'https://hypha.earth',
  'https://explorer-api.walletconnect.com',
] as const;

/**
 * Servers the sign-in window's page side talks to, beyond the provider itself. Measured with the
 * policy enforced (wallet sign-in, WalletConnect, Coinbase), plus the hosts Privy documents for its
 * own RPC, the other WalletConnect relay and Coinbase Wallet's mobile link.
 * https://docs.privy.io/security/implementation-guide/content-security-policy
 */
export const SIGN_IN_CONNECT_SOURCES = [
  'https://*.rpc.privy.systems',
  'https://mainnet.base.org',
  'https://explorer-api.walletconnect.com',
  'https://api.web3modal.org',
  'https://pulse.walletconnect.org',
  'wss://relay.walletconnect.com',
  'wss://relay.walletconnect.org',
  'wss://www.walletlink.org',
] as const;

/** Frames: the sign-in window, WalletConnect's domain check, the captcha (when turned on in Privy). */
export const SIGN_IN_FRAME_SOURCES = [
  ...SIGN_IN_PROVIDER_ORIGINS,
  'https://verify.walletconnect.com',
  'https://verify.walletconnect.org',
  'https://challenges.cloudflare.com',
] as const;

/** The captcha script Privy loads when captcha is turned on (Cloudflare Turnstile). */
const CAPTCHA_SCRIPT_SOURCE = 'https://challenges.cloudflare.com';

/** Read one by one: the build inlines each of these, it cannot inline `process.env` as a whole. */
function buildEnv(): Record<string, string | undefined> {
  return {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_IMAGE_HOSTS: process.env.NEXT_PUBLIC_IMAGE_HOSTS,
    NEXT_PUBLIC_RPC_URL: process.env.NEXT_PUBLIC_RPC_URL,
    NEXT_PUBLIC_CONNECT_SOURCES: process.env.NEXT_PUBLIC_CONNECT_SOURCES,
  };
}

/**
 * The approval page signs with the person's smart wallet (#3010): it talks to the chain's RPC and
 * to the wallet's bundler and paymaster, the same servers the Hypha app allows for its own sends
 * (`NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_CONNECT_SOURCES`). Only `https:` and `wss:` origins are
 * kept, whole entries only: anything else would widen or break the policy.
 */
function signingConnectSources(env: Record<string, string | undefined>) {
  const entries = [
    env.NEXT_PUBLIC_RPC_URL ?? '',
    ...(env.NEXT_PUBLIC_CONNECT_SOURCES ?? '').split(','),
  ];
  const out = new Set<string>();
  for (const raw of entries) {
    const entry = raw.trim();
    if (!/^(https|wss):\/\/[^\s;,'"]+$/.test(entry)) continue;
    // A source with a wildcard host is kept as written (`https://*.example.org`).
    if (entry.includes('*')) {
      if (/^(https|wss):\/\/\*\.[a-z0-9.-]+$/i.test(entry)) out.add(entry);
      continue;
    }
    try {
      out.add(new URL(entry).origin);
    } catch {
      /* not a URL: skipped */
    }
  }
  return [...out];
}

/** Trimmed on purpose: a comma left in a host would split the header into two policies. */
function imageHostSources(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)
    .map((host) => `https://${host}`);
}

export type AuthPagesCspOptions = {
  /** A fresh value per response; only scripts carrying it run inline. */
  nonce: string;
  /** The approval page of an operation: it also reaches the wallet's servers to sign. */
  signing?: boolean;
  env?: Record<string, string | undefined>;
};

/**
 * The Content-Security-Policy of the authorization server's pages (`/auth/*`: sign-in, consent,
 * connected apps), sent by the middleware with a nonce per response (src/lib/auth-pages-middleware.ts).
 * The app icon route keeps its own, `CLIENT_ICON_CSP`.
 * - scripts: our own host and the nonce, no inline handlers, no `eval` (the dev server needs `eval`);
 * - styles: inline allowed, the sign-in window and WalletConnect insert styles at run time;
 * - images: space logos (UploadThing, the configured image hosts) and the sign-in window's images;
 * - connections and frames: the sign-in provider and the wallets it offers; on the approval page
 *   also the chain's RPC and the smart wallet's bundler and paymaster;
 * - `form-action 'none'`: the pages post with `fetch` and navigate with `location.assign`, which
 *   this does not limit. A real form post (a redirect back to the app after it) would be blocked;
 * - never framed, no plugins, no `<base>`, no media.
 */
export function authPagesCsp({
  nonce,
  signing = false,
  env = buildEnv(),
}: AuthPagesCspOptions): string {
  const dev = env.NODE_ENV === 'development';
  const imageSrc = [
    "'self'",
    // The sign-in window's own icons; WalletConnect's window shows its logos as blobs.
    'data:',
    'blob:',
    // Space logos: uploads (older ones on utfs.io) and the configured image hosts.
    ...UPLOADTHING_MEDIA_SOURCES,
    ...imageHostSources(env.NEXT_PUBLIC_IMAGE_HOSTS),
    ...SIGN_IN_IMAGE_SOURCES,
  ];
  const directives: [string, ...string[]][] = [
    ['default-src', "'self'"],
    [
      'script-src',
      "'self'",
      `'nonce-${nonce}'`,
      CAPTCHA_SCRIPT_SOURCE,
      // The dev server (React's debugging, fast refresh) evaluates code.
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    // WalletConnect's window imports a Google font; blocked, it uses a fallback font.
    ['style-src', "'self'", "'unsafe-inline'"],
    ['font-src', "'self'"],
    ['img-src', ...imageSrc],
    [
      'connect-src',
      "'self'",
      ...SIGN_IN_PROVIDER_ORIGINS,
      ...SIGN_IN_CONNECT_SOURCES,
      ...(signing ? signingConnectSources(env) : []),
    ],
    ['frame-src', ...SIGN_IN_FRAME_SOURCES],
    // As Privy documents them.
    ['worker-src', "'self'"],
    ['manifest-src', "'self'"],
    ['media-src', "'none'"],
    ['object-src', "'none'"],
    ['base-uri', "'none'"],
    ['form-action', "'none'"],
    ['frame-ancestors', "'none'"],
  ];
  return directives.map((d) => d.join(' ')).join('; ');
}

/** Request header the auth layout reads the nonce from (for the theme script). */
export const NONCE_HEADER = 'x-nonce';

/** Sent with the policy on every page response. */
export const AUTH_PAGES_HEADERS = [
  ['X-Frame-Options', 'DENY'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Referrer-Policy', 'strict-origin-when-cross-origin'],
] as const;

/**
 * The app icon route (`/auth/client-icon/...`) serves only an image: nothing in it may load or run
 * anything. The route sets the same value itself, and next.config sends it as well.
 */
export const CLIENT_ICON_CSP = "default-src 'none'; frame-ancestors 'none'";
