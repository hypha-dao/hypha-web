import 'server-only';
import { getAppBaseUrl } from '../../common/server/get-app-url';

const DEFAULT_LANG = 'en';

/** A locale segment such as `en` or `pt-BR`; anything else falls back to `en` (it ends up in a URL). */
export function sanitizeBankingLang(lang: string | null | undefined): string {
  return lang && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(lang) ? lang : DEFAULT_LANG;
}

function resolveBankingAppOrigin(): string {
  const hasConfiguredOrigin = Boolean(
    process.env.NEXT_PUBLIC_APP_URL?.trim() || process.env.VERCEL_URL?.trim(),
  );
  return hasConfiguredOrigin ? getAppBaseUrl() : 'http://localhost:3000';
}

/**
 * Bridge KYC redirect after ToS / verification — treasury tab, bank accounts sub-tab.
 *
 * The origin comes from `getAppBaseUrl()` (`NEXT_PUBLIC_APP_URL`, else the deployment host on
 * previews, else the canonical app origin on production). This used to be
 * `a ?? b ? x : y`, which parses as `(a ?? b) ? x : y`: on Vercel `VERCEL_URL` is always set, so
 * it always used the per-deployment host and ignored `NEXT_PUBLIC_APP_URL` — users returned from KYC
 * onto another origin, signed out. Local dev (nothing configured) still returns localhost.
 */
export function buildBankingKycRedirectUri(
  lang: string,
  spaceSlug: string,
): string {
  return `${resolveBankingAppOrigin()}/${lang}/dho/${encodeURIComponent(
    spaceSlug,
  )}/treasury?tab=bank-accounts&banking=return`;
}

/**
 * Where Bridge's terms page sends the contact back to: the public verify page, with the
 * confirmation token (it carries the form data and authorizes the next step).
 */
export function buildBankingVerifyRedirectUri(
  lang: string,
  token: string,
): string {
  return `${resolveBankingAppOrigin()}/${lang}/verify/banking?token=${encodeURIComponent(
    token,
  )}`;
}

/** Same, for a person's own banking page (my wallet). */
export function buildPersonalBankingKycRedirectUri(lang: string): string {
  return `${resolveBankingAppOrigin()}/${lang}/my-wallet/banking?banking=return`;
}
