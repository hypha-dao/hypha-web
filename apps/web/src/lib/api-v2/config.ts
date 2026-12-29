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
 * - Its protected-resource metadata (RFC 9728, #3022) is built here from the same entry.
 */
import { kindOfResource } from '@hypha-platform/auth-server/server';

export const API_V2_PATH = '/api/v2';
export const API_V2_SCOPE = 'spaces:read';
/** RFC 9728: the well-known prefix goes between the resource's origin and its path. */
export const API_V2_METADATA_PATH = `/.well-known/oauth-protected-resource${API_V2_PATH}`;
/**
 * The scopes the metadata may name, out of those the resource accepts. Narrower on purpose: a
 * client may ask for everything listed, and a sign-in naming a scope its registration does not
 * hold is refused (`invalid_scope`). `spaces:create` is added when apps are given it.
 */
export const API_V2_ADVERTISED_SCOPES: readonly string[] = [
  'spaces:read',
  'offline_access',
];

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
    /** Host of the API resource: the only one its metadata is served on. */
    host: string;
    resourceMetadataUrl: string;
    scopesSupported: readonly string[];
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
  const { origin, host } = new URL(audience);
  const allowedScopes = [...as.scopesForResource(audience)];
  return {
    active: {
      issuer: as.issuer,
      allowedPersonIds: as.allowedPersonIds,
      audience,
      allowedScopes,
      host,
      resourceMetadataUrl: `${origin}${API_V2_METADATA_PATH}`,
      scopesSupported: allowedScopes.filter((scope) =>
        API_V2_ADVERTISED_SCOPES.includes(scope),
      ),
    },
  };
}
