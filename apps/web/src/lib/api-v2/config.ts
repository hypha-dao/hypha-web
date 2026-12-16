/**
 * Configuration of the integration API v2 (#3009), read from the authorization server's
 * configuration once per server instance.
 *
 * - The API exists only while the authorization server is on (it is production only, and off on
 *   every other Vercel environment) and `AUTH_SERVER_RESOURCES` lists the API resource: the entry
 *   whose path is exactly `/api/v2`. That entry is the audience every token must carry (RFC 8707),
 *   compared as configured. Otherwise every route answers 404: there is no API on this deployment.
 * - The resource's row on the authorization server is the API's switch: read on every request,
 *   a disabled row answers 503 (`resourceEnabled` in the handler deps).
 * - The API has no channel in its URL: each request is served on the calling app's own channel
 *   (`authorizeRequest`, `Surface.channel` absent).
 */
import { kindOfResource } from '@hypha-platform/auth-server/server';

export const API_V2_PATH = '/api/v2';
export const API_V2_SCOPE = 'spaces:read';

export type ApiV2AuthServerView =
  | {
      enabled: true;
      issuer: string;
      resources: readonly string[];
      allowedPersonIds: ReadonlySet<string>;
      /** The scopes the authorization server accepts for a resource now. */
      scopesForResource: (resource: string) => readonly string[];
    }
  | { enabled: false };

export type ApiV2Config = {
  active: {
    issuer: string;
    allowedPersonIds: ReadonlySet<string>;
    /** The API resource identifier: the token's audience. */
    audience: string;
    allowedScopes: readonly string[];
  } | null;
  /** Why it is off (operator log only, never shown to a caller). */
  reason?: string;
};

/** The configured API resource: an API-kind identifier whose path is exactly `/api/v2`. */
export function apiV2Resource(resources: readonly string[]): string | null {
  for (const identifier of resources) {
    if (kindOfResource(identifier) !== 'api') continue;
    try {
      const url = new URL(identifier);
      if (url.pathname === API_V2_PATH && !url.search && !url.hash)
        return identifier;
    } catch {
      /* not a URL: skipped */
    }
  }
  return null;
}

export function loadApiV2Config(as: ApiV2AuthServerView): ApiV2Config {
  if (!as.enabled)
    return { active: null, reason: 'the authorization server is off' };
  const audience = apiV2Resource(as.resources);
  if (!audience)
    return {
      active: null,
      reason: `AUTH_SERVER_RESOURCES has no ${API_V2_PATH} resource`,
    };
  return {
    active: {
      issuer: as.issuer,
      allowedPersonIds: as.allowedPersonIds,
      audience,
      allowedScopes: [...as.scopesForResource(audience)],
    },
  };
}
