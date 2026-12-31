import 'server-only';
import { headers } from 'next/headers';
import { checkRateLimit } from '@vercel/firewall';
import {
  bindCallerToChannel,
  createApprovalDeps,
  createConfirmDeps,
  resolveCaller,
  resolveChannelAccess,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import {
  allowedScopesForResource,
  loadAuthServerConfig,
} from '@hypha-platform/auth-server/server';
import { createRateSlot } from '../authorize-request';
import {
  createFirewallWriteRateLimiter,
  operationPrepareWindows,
} from '../write-rate-limit';
import { isAuthServerResourceEnabled } from '../../app/(auth)/auth/_lib/server';
import { loadApiV2Config, type ApiV2Config } from './config';
import { createApiV2 } from './request-handler';

/**
 * The one place that wires the integration API v2 into the app. Route files import `apiV2Route`
 * from here and give it a core builder; they build no response themselves. The API's metadata
 * route takes `apiV2Metadata`.
 */

let config: ApiV2Config | undefined;
function getApiV2Config(): ApiV2Config {
  if (config) return config;
  const as = loadAuthServerConfig();
  config = loadApiV2Config(
    as.enabled
      ? {
          enabled: true,
          issuer: as.issuer,
          resources: as.resources,
          allowedPersonIds: as.allowedPersonIds,
          scopesForResource: (resource) =>
            allowedScopesForResource(resource, as),
        }
      : { enabled: false },
  );
  if (!config.active) console.info('[api-v2] off', { reason: config.reason });
  return config;
}

/**
 * The environment of the channel sources requests read: production, named on purpose (K120), as
 * the hosted MCP server. The Hypha channel keeps the app's own database whatever this says.
 */
const SOURCE_ENVIRONMENT = 'production';

// A coarse per-instance safety net, the API's own (not shared with the MCP); the platform firewall
// rule is the real flood control.
const slot = createRateSlot({ limit: 120, windowMs: 60_000 });

export const { route: apiV2Route, metadata: apiV2Metadata } = createApiV2({
  getConfig: getApiV2Config,
  resourceEnabled: isAuthServerResourceEnabled,
  resolve: (claims) => resolveCaller(claims),
  resolveChannel: (input) =>
    resolveChannelAccess({ ...input, environment: SOURCE_ENVIRONMENT }),
  // The request passed the token, channel, grant and scope checks: a person with no row in the
  // channel's database yet gets one now (K155), as on the MCP path.
  bindPerson: (caller, channelId) =>
    bindCallerToChannel(caller, channelId, { onMissing: 'create' }),
  slot,
});

// Built on the first prepare, so the rule id is read at run time.
let prepareLimiter: WriteRateLimiter | undefined;

/**
 * The person's minute for preparing operations (#3010): a firewall rule where configured in
 * production, else counted in memory on this instance. The hour is counted from the stored operations
 * (`prepareOperation`).
 */
export const operationPrepareLimiter: WriteRateLimiter = {
  take: (key) =>
    (prepareLimiter ??= createFirewallWriteRateLimiter(
      operationPrepareWindows(process.env),
      {
        check: checkRateLimit,
        requestHeaders: headers,
        production: process.env.NODE_ENV === 'production',
      },
    )).take(key),
};

/**
 * Whether the integration API v2 exists on this deployment (an `/api/v2` resource is configured on
 * the authorization server). The approval page of operations answers 404 while it does not.
 */
export function isApiV2Configured(): boolean {
  return getApiV2Config().active !== null;
}

/** Finishing a submitted operation from the chain (#3010): Privy for the wallet, Base for the chain. */
export const operationConfirmDeps = createConfirmDeps();

/** The approval page's dependencies, on the same source environment as the API's requests. */
export const operationApprovalDeps = createApprovalDeps({
  environment: SOURCE_ENVIRONMENT,
  apiEnabled: async () => {
    const { active } = getApiV2Config();
    return active !== null && isAuthServerResourceEnabled(active.audience);
  },
});
