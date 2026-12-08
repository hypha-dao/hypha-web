/**
 * Configuration of the hosted MCP server, read from the environment once per server instance.
 *
 * - `MCP_SERVER_ENABLED`: only the exact string "true" turns the server on (off by default).
 * - `MCP_SERVER_KILL_SWITCH`: the exact string "true" turns it off again at once, with the
 *   clear "temporarily unavailable" answer (E8).
 * - Production only: on Vercel any `VERCEL_ENV` other than `production` is off (Preview shares
 *   production Privy and data, D44).
 * - `MCP_LEGACY_PATH_ENABLED`: the legacy `/mcp` path (the Hypha channel's, before channels had
 *   their own URL). On unless exactly "false"; setting it to "false" retires the path with a
 *   deploy and no code change (it then answers a plain 404). Removing `/mcp` from
 *   `AUTH_SERVER_RESOURCES` turns it off as well (with its row disabled on the authorization
 *   server's side).
 * - The MCP host is that of the MCP resources in `AUTH_SERVER_RESOURCES` (frozen before the first
 *   run, D45); the server answers on that host only. Every channel is served at
 *   `<origin>/mcp/<channel slug>` (K145, K148) and the access token must have been issued for
 *   exactly that URL; the legacy `/mcp` keeps its own, for Hypha.
 */
import {
  channelResourceIdentifier,
  isHyphaMcpResource,
  mcpOrigin,
} from '@hypha-platform/auth-server/server';

export const MCP_SCOPE = 'spaces:read';
export const MCP_DEFAULT_HOST = 'mcp.hypha.earth';
export const MCP_METADATA_PATH = '/.well-known/oauth-protected-resource/mcp';

/** What one MCP URL tells the client and the guard: who the token is for and where to discover it. */
export type McpSurfaceConfig = {
  /** The URL itself: the token's audience and the metadata's `resource`. */
  audience: string;
  resourceMetadataUrl: string;
  scopesSupported: readonly string[];
};

type Env = Record<string, string | undefined>;

/** The parts of the authorization server's configuration the MCP needs. */
export type AuthServerView =
  | {
      enabled: true;
      issuer: string;
      resources: readonly string[];
      allowedPersonIds: ReadonlySet<string>;
      /**
       * The scopes the authorization server accepts for a resource now (its channel list).
       * Asked for the resource this server selected, so `scopes_supported` is exactly what a
       * token for it can carry.
       */
      scopesForResource: (resource: string) => readonly string[];
      /**
       * `MCP_WRITES_ENABLED`, read by the authorization server: the one switch for both the
       * write scope and the write tools, so the two can never disagree.
       */
      writesEnabled: boolean;
    }
  | { enabled: false };

export type McpConfig = {
  /** Host the server answers on; every other host gets a plain 404. */
  host: string;
  /** Present when the server is on. */
  active: {
    origin: string;
    issuer: string;
    allowedPersonIds: ReadonlySet<string>;
    /** The legacy `/mcp` surface (Hypha's, during the cut-over). */
    audience: string;
    resourceMetadataUrl: string;
    scopesSupported: readonly string[];
    /**
     * The legacy `/mcp` path answers only while this is true: `/mcp` is in
     * `AUTH_SERVER_RESOURCES` and `MCP_LEGACY_PATH_ENABLED` is not "false".
     */
    legacyEnabled: boolean;
    /** The surface of a channel: `<origin>/mcp/<slug>`, its metadata URL and its allowed scopes. */
    forChannel(slug: string): McpSurfaceConfig;
    /** Write tools are listed and callable (with the write scope) only while this is true. */
    writesEnabled: boolean;
  } | null;
  /** Why it is off (operator log only, never shown to a caller). */
  reason?: string;
};

/** The path of a channel's metadata document: the MCP path appended to the well-known prefix. */
export const channelMetadataUrl = (origin: string, slug: string) =>
  `${origin}${MCP_METADATA_PATH}/${slug}`;

const urlOf = (identifier: string): URL | null => {
  try {
    return new URL(identifier);
  } catch {
    return null;
  }
};

export function loadMcpConfig(env: Env, as: AuthServerView): McpConfig {
  // The MCP host: that of Hypha's own MCP resource (`/mcp` or `/mcp/hypha`), else of any MCP
  // resource, so retiring `/mcp` from the list does not switch the server off.
  const hyphaEntry = as.enabled
    ? as.resources.find(isHyphaMcpResource)
    : undefined;
  const configuredOrigin = as.enabled
    ? (hyphaEntry && urlOf(hyphaEntry)?.origin) || mcpOrigin(as.resources)
    : null;
  let host = MCP_DEFAULT_HOST;
  let origin = `https://${MCP_DEFAULT_HOST}`;
  if (configuredOrigin) {
    try {
      const url = new URL(configuredOrigin);
      host = url.host;
      origin = url.origin;
    } catch {
      // keep the defaults; the server stays off below
    }
  }
  const off = (reason: string): McpConfig => ({ host, active: null, reason });

  if (env.MCP_SERVER_ENABLED !== 'true')
    return off('MCP_SERVER_ENABLED is not "true"');
  if (env.MCP_SERVER_KILL_SWITCH === 'true') return off('kill switch is on');
  if (env.VERCEL_ENV && env.VERCEL_ENV !== 'production') {
    return off('not a production deployment');
  }
  if (!as.enabled) return off('the authorization server is off');
  if (!configuredOrigin)
    return off('AUTH_SERVER_RESOURCES has no MCP resource');
  try {
    new URL(configuredOrigin);
  } catch {
    return off('the MCP resource is not a valid URL');
  }
  // The legacy `/mcp` entry on this origin, as configured: a token's audience is compared as a
  // string. Without one, the legacy path is off (its resource is retired on the AS side).
  const legacyResource = as.resources.find((r) => {
    const url = urlOf(r);
    return url?.origin === origin && url.pathname === '/mcp';
  });
  const audience = legacyResource ?? `${origin}/mcp`;

  return {
    host,
    active: {
      origin,
      issuer: as.issuer,
      allowedPersonIds: as.allowedPersonIds,
      audience,
      resourceMetadataUrl: `${origin}${MCP_METADATA_PATH}`,
      scopesSupported: [...as.scopesForResource(audience)],
      legacyEnabled:
        legacyResource !== undefined && env.MCP_LEGACY_PATH_ENABLED !== 'false',
      forChannel: (slug) => {
        const url = channelResourceIdentifier(origin, slug);
        return {
          audience: url,
          resourceMetadataUrl: channelMetadataUrl(origin, slug),
          scopesSupported: [...as.scopesForResource(url)],
        };
      },
      writesEnabled: as.writesEnabled,
    },
  };
}
