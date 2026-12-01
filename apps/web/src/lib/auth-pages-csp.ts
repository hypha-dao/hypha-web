// Imported by next.config.ts, so only relative imports (no path aliases).
import {
  cspImageSrcSources,
  matrixHomeserverOrigin,
  parseCspImageHosts,
} from '../../../../packages/core/src/common/csp-media-src';

/**
 * Images the sign-in window (Privy) shows, found by opening it locally with this policy on:
 * the Hypha logo set in the Privy dashboard (on hypha.earth) and the wallet logos (WalletConnect).
 */
export const SIGN_IN_IMAGE_SOURCES = [
  'https://hypha.earth',
  'https://explorer-api.walletconnect.com',
] as const;

/**
 * The Content-Security-Policy of the authorization server's pages (`/auth/*`: sign-in, consent,
 * connected apps, the app icon). The middleware skips these paths, so next.config sends this.
 * - `img-src`: the same image hosts as the main app (space logos in the consent picker, the
 *   sign-in window's images, `SIGN_IN_IMAGE_SOURCES`); the app's icon comes from our own host (`/auth/client-icon/...`);
 * - `object-src 'none'`, `base-uri 'self'`: no plugins, no `<base>` pointing elsewhere;
 * - `frame-ancestors 'none'`: no page may frame them.
 * Scripts, connections, frames and form targets are not limited here yet: the sign-in provider
 * and the redirect back to the app need them tested first.
 */
export function authPagesCsp(
  env: Record<string, string | undefined> = process.env,
): string {
  const imageSrc = cspImageSrcSources({
    imageHosts: parseCspImageHosts(env.NEXT_PUBLIC_IMAGE_HOSTS),
    matrixOrigin: matrixHomeserverOrigin(env.NEXT_PUBLIC_MATRIX_HOMESERVER_URL),
  });
  return [
    `img-src ${[...imageSrc, ...SIGN_IN_IMAGE_SOURCES].join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/**
 * The app icon route (`/auth/client-icon/...`) serves only an image: nothing in it may load or run
 * anything. The route sets the same value itself; next.config must send it too, because a
 * next.config header replaces the route's own one of the same name.
 */
export const CLIENT_ICON_CSP = "default-src 'none'; frame-ancestors 'none'";
