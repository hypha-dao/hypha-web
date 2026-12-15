import {
  channelSlugOfResource,
  guardResource,
  kindOfResource,
  type AuthServerConfig,
  type VerifiedAccessToken,
} from '@hypha-platform/auth-server/server';
import type {
  Caller,
  ChannelAccess,
  ChannelAccessInput,
  Failure,
  PlatformCaller,
  VerifiedClaims,
} from '@hypha-platform/core/server';

/**
 * The one entry helper for every authorization-server-protected surface (the MCP now, the
 * API routes later). Fixed order, every request: GUARD (token, audience, whitelist, scope)
 * -> CALLER CLAIM -> optional client check -> CHANNEL (channel active, the client's grant on it
 * active, its source; read every request, no cache) and RESOLVER (token subject to a person),
 * read together -> RATE SLOT. A surface is configuration, never code, so a new surface cannot skip
 * a step.
 */
export type Surface = {
  /** The resource the token must have been issued for (RFC 8707). */
  audience: string;
  /** The scope the token must carry. */
  scope: string;
  /**
   * The channel slug this surface serves (#2781, K145): the one in the URL the request came to,
   * equal to the channel named by `audience` (checked here). Absent for a surface with no channel
   * in its URL (the API): the request is then on the client's own channel.
   */
  channel?: string;
  /**
   * The scopes the resource accepts now (the authorization server's allowed scopes for it). The
   * request uses only token scopes that are also here and within the channel grant's ceiling.
   * Absent: no limit beyond the token and the ceiling.
   */
  allowedScopes?: readonly string[];
  /** Protected-resource metadata URL (RFC 9728), added to every 401 challenge. */
  resourceMetadataUrl?: string;
  /**
   * Optional client-key check for surfaces that identify the client another way as well (the
   * API's `client_mismatch` rule). Return a response to refuse. The MCP carries no client key.
   */
  checkClient?: (
    request: Request,
    token: VerifiedAccessToken,
  ) => Promise<Response | null>;
};

export type RateSlot = {
  /** Take one slot for this person; `retryAfterSeconds` is set when the limit is hit. */
  take(key: string): { ok: true } | { ok: false; retryAfterSeconds: number };
};

export type ResolveResult = { ok: true; caller: PlatformCaller } | Failure;

export type BindResult =
  | { ok: true; caller: Extract<Caller, { kind: 'user' }> }
  | Failure;

export type AuthorizeDeps = {
  config: Pick<AuthServerConfig, 'allowedPersonIds'> & { issuer?: string };
  /** Test seam: the issuer's key set; defaults to the issuer's own (remote, cached). */
  keys?: Parameters<typeof guardResource>[2]['keys'];
  resolve: (claims: VerifiedClaims) => Promise<ResolveResult>;
  /**
   * The channel check (#2781 PR 4): the channel's and the grant's status as stored now, and the
   * channel's source opened for the request. Called on every request; never cached.
   */
  resolveChannel: (input: ChannelAccessInput) => Promise<ChannelAccess>;
  /**
   * The person as the resolved channel knows them (K155): only the token subject is looked up
   * there. Runs after the channel check, which opens the channel's source, and after every other
   * check passed, since a person with no row there gets one now (subject only). The rate slot
   * comes after it and counts only requests that passed it, so a rate-limited request is never a
   * person's first and writes nothing.
   */
  bindPerson: (
    caller: PlatformCaller,
    channelId: string,
  ) => Promise<BindResult>;
  slot?: RateSlot;
};

/** A request that passed the guard but cannot proceed as a person; shown as a clear tool error. */
export type Refusal = {
  code:
    | 'no_profile'
    | 'rate_limited'
    | 'person_required'
    | 'channel_inactive'
    | 'grant_missing'
    | 'grant_inactive'
    | 'scope_not_allowed'
    | 'source_unavailable';
  message: string;
  retryAfterSeconds?: number;
};

/**
 * What a person reads when the channel refuses a request, as a tool error. User-facing words (kit
 * K153): "app" for the client, "substrate" for the channel. Each says what the person can do.
 */
export const CHANNEL_REFUSAL_MESSAGES: Record<
  Exclude<Refusal['code'], 'no_profile' | 'rate_limited'>,
  string
> = {
  person_required:
    'This app is not acting for a signed-in person. Connect it again and sign in to Hypha.',
  channel_inactive:
    'This substrate is not available at the moment. Try again later, or ask the people who run it.',
  grant_missing:
    'This app is not connected to this substrate. Ask the people who run the substrate to allow this app, then connect it again.',
  grant_inactive:
    "This app's connection to this substrate is paused or was ended. Ask the people who run the substrate to restore it, then connect it again.",
  scope_not_allowed:
    'This substrate no longer allows this app to read here. Ask the people who run the substrate to allow it, then connect it again.',
  source_unavailable:
    "This substrate's data cannot be reached at the moment. Try again in a few minutes.",
};

/** The channel a request resolved to: what the tools read and write in. */
export type ResolvedChannel = {
  id: string;
  slug: string;
  /** The scopes the channel's grant allows this app: the limit the write check asks against. */
  ceiling: readonly string[];
  /** Whether the channel's signal votes are also recorded on chain. */
  publishVotesOnChain: boolean;
};

export type AuthorizeResult =
  | { ok: false; response: Response }
  | {
      ok: true;
      access:
        | {
            kind: 'caller';
            caller: Extract<Caller, { kind: 'user' }>;
            channel: ResolvedChannel;
          }
        | {
            kind: 'refused';
            refusal: Refusal;
            /** Who was refused, when known, for the write log line (ids only). */
            audit?: { channelId?: string; personId?: number };
          };
      /** For the log line only (allow-listed fields), never for decisions. */
      clientId: string;
    };

function withResourceMetadata(
  response: Response,
  resourceMetadataUrl: string | undefined,
): Response {
  const challenge = response.headers.get('www-authenticate');
  if (!resourceMetadataUrl || !challenge) return response;
  const headers = new Headers(response.headers);
  headers.set(
    'www-authenticate',
    `${challenge}, resource_metadata="${resourceMetadataUrl}"`,
  );
  return new Response(response.body, { status: response.status, headers });
}

/** The 401 of a token the resource cannot accept, with the same shape as the guard's. */
function invalidToken(resourceMetadataUrl: string | undefined): Response {
  return withResourceMetadata(
    new Response(JSON.stringify({ error: 'invalid_token' }), {
      status: 401,
      headers: {
        'content-type': 'application/json',
        'www-authenticate': 'Bearer error="invalid_token"',
        'cache-control': 'no-store',
      },
    }),
    resourceMetadataUrl,
  );
}

/**
 * The scopes a request may use: the token's, within the grant's ceiling and the resource's
 * allowed scopes. The person's own rights in a Space still limit what any of them reach.
 */
export function effectiveScopes(
  token: readonly string[],
  ceiling: readonly string[],
  allowed: readonly string[] | undefined,
): string[] {
  const inCeiling = new Set(ceiling);
  const inResource = allowed ? new Set(allowed) : null;
  return token.filter(
    (scope) => inCeiling.has(scope) && (!inResource || inResource.has(scope)),
  );
}

export async function authorizeRequest(
  request: Request,
  surface: Surface,
  deps: AuthorizeDeps,
): Promise<AuthorizeResult> {
  // 1. Guard (never reimplemented here).
  const guard = await guardResource(request, deps.config, {
    audience: surface.audience,
    scope: surface.scope,
    keys: deps.keys,
  });
  if (!guard.ok) {
    return {
      ok: false,
      response: withResourceMetadata(
        guard.response,
        surface.resourceMetadataUrl,
      ),
    };
  }
  const token = guard.caller;
  const refused = (refusal: Refusal): AuthorizeResult => ({
    ok: true,
    clientId: token.clientId,
    access: { kind: 'refused', refusal },
  });

  // 2. The caller claim: required, from a closed list (PR 2 stamps every token). Missing or
  // unknown is a token this resource does not accept. A client's own machine token (`service`)
  // has no route yet.
  if (token.caller === null)
    return {
      ok: false,
      response: invalidToken(surface.resourceMetadataUrl),
    };
  if (token.caller !== 'person')
    return refused({
      code: 'person_required',
      message: CHANNEL_REFUSAL_MESSAGES.person_required,
    });

  // 3. Optional client check.
  const clientRefused = await surface.checkClient?.(request, token);
  if (clientRefused) return { ok: false, response: clientRefused };

  // 4. Channel and person, read together. The surface's channel must be the one its audience
  // names (the edge builds both from the same URL; a mismatch is a wiring error, refused).
  if (
    surface.channel !== undefined &&
    channelSlugOfResource(surface.audience) !== surface.channel
  )
    return {
      ok: false,
      response: invalidToken(surface.resourceMetadataUrl),
    };
  const [channel, resolved] = await Promise.all([
    deps.resolveChannel({
      clientId: token.clientId,
      channelSlug: surface.channel ?? null,
      audienceChannels: token.aud.map((resource) =>
        kindOfResource(resource) === 'mcp'
          ? channelSlugOfResource(resource)
          : null,
      ),
    }),
    deps.resolve({
      kind: 'user',
      sub: token.sub,
      clientId: token.clientId,
      scopes: token.scopes,
      // The verifier already refused a token without a valid grant claim. `'all'` is the
      // resolver's `null` (no restriction beyond the person's own rights).
      spaceGrants: token.spaceGrants === 'all' ? null : token.spaceGrants,
      // Self-declared by the client; the origin label of what it writes (#2756: from the token,
      // never from the authorization server's tables).
      clientName: token.clientName,
    }),
  ]);
  if (!channel.ok) {
    // Resources of two channels in one token: the authorization server never issues one (PR 3b),
    // so it is a token this resource does not accept.
    if (channel.code === 'mixed_channels')
      return {
        ok: false,
        response: invalidToken(surface.resourceMetadataUrl),
      };
    return refused({
      code: channel.code,
      message: CHANNEL_REFUSAL_MESSAGES[channel.code],
    });
  }
  // The surface's own scope must also be within the grant's ceiling and the resource's list: a
  // token that still holds it is not enough once the ceiling was lowered.
  if (
    effectiveScopes([surface.scope], channel.ceiling, surface.allowedScopes)
      .length === 0
  )
    return refused({
      code: 'scope_not_allowed',
      message: CHANNEL_REFUSAL_MESSAGES.scope_not_allowed,
    });
  if (!resolved.ok) {
    return refused({
      code: 'no_profile',
      message:
        resolved.message ??
        'No Hypha profile exists for this account. Create one in Hypha first.',
    });
  }

  let bound: BindResult;
  try {
    bound = await deps.bindPerson(resolved.caller, channel.channelId);
  } catch (error) {
    const e = error as { name?: string; code?: string };
    console.warn('[authorize] the person could not be read in the channel', {
      channelId: channel.channelId,
      name: e?.name,
      code: e?.code,
    });
    return refused({
      code: 'source_unavailable',
      message: CHANNEL_REFUSAL_MESSAGES.source_unavailable,
    });
  }
  if (!bound.ok) {
    return refused({
      code: 'no_profile',
      message:
        bound.message ?? 'You have not taken part in this substrate yet.',
    });
  }

  // 5. Rate slot.
  const slot = deps.slot?.take(token.sub);
  if (slot && !slot.ok) {
    return refused({
      code: 'rate_limited',
      message: `Too many requests. Try again in ${slot.retryAfterSeconds} seconds.`,
      retryAfterSeconds: slot.retryAfterSeconds,
    });
  }

  const caller = bound.caller;
  return {
    ok: true,
    clientId: token.clientId,
    access: {
      kind: 'caller',
      caller: caller.via
        ? {
            ...caller,
            via: {
              ...caller.via,
              scopes: effectiveScopes(
                caller.via.scopes ?? [],
                channel.ceiling,
                surface.allowedScopes,
              ),
            },
          }
        : caller,
      channel: {
        id: channel.channelId,
        slug: channel.slug,
        ceiling: channel.ceiling,
        publishVotesOnChain: channel.publishVotesOnChain,
      },
    },
  };
}

/**
 * A fixed-window limiter held in memory. It is per server instance, so it is a coarse
 * safety net against a runaway client, not a global quota; the platform firewall rule is the
 * real flood control (K33).
 */
export function createRateSlot(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}): RateSlot {
  const now = options.now ?? Date.now;
  const windows = new Map<string, { start: number; count: number }>();
  return {
    take(key) {
      const t = now();
      const w = windows.get(key);
      if (!w || t - w.start >= options.windowMs) {
        windows.set(key, { start: t, count: 1 });
        if (windows.size > 5000) {
          for (const [k, v] of windows) {
            if (t - v.start >= options.windowMs) windows.delete(k);
          }
        }
        return { ok: true };
      }
      if (w.count >= options.limit) {
        return {
          ok: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((w.start + options.windowMs - t) / 1000),
          ),
        };
      }
      w.count += 1;
      return { ok: true };
    },
  };
}
