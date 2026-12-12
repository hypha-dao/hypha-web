import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { SPACE_GRANTS_CLAIM, parseGrantClaim, type GrantValue } from './grants';
import { CLIENT_NAME_CLAIM, parseClientNameClaim } from './client-name';
import { CALLER_CLAIM, parseCallerClaim, type CallerKind } from './caller';
import {
  AUTH_SERVER_API_BASE_PATH,
  AUTH_SERVER_JWKS_PATH,
  loadAuthServerConfig,
} from './config';

export type VerifiedAccessToken = {
  /** Person id: the Privy user id (= people.sub). */
  sub: string;
  /** Client id (the Client ID Metadata Document URL for unregistered AI apps). */
  clientId: string;
  scopes: string[];
  aud: string[];
  /**
   * What the person granted this client (`space_grants` claim): `'all'`, or the database space
   * ids. A token without a valid claim is refused (never read as "all").
   */
  spaceGrants: GrantValue;
  /**
   * The name the client declared for itself (`client_name` claim), cleaned and capped. Self-
   * declared, so unverified; `null` when the token has none (tokens minted before the claim).
   */
  clientName: string | null;
  /**
   * Who the token acts for (`caller` claim, #2781): `person` or `service`, or null when the claim
   * is missing or outside the closed list. The resource side refuses null (`authorizeRequest`).
   */
  caller: CallerKind | null;
};

export type VerifyAccessTokenOptions = {
  /** The resource this token must have been issued for (RFC 8707). */
  audience: string | string[];
  /** Defaults to AUTH_SERVER_ISSUER. */
  issuer?: string;
  /** Defaults to the issuer's own key set (remote, cached). Inject for tests or same-process use. */
  keys?: JWTVerifyGetKey;
};

export class AccessTokenError extends Error {
  constructor(
    readonly code: 'invalid_token' | 'auth_server_disabled',
    message: string,
  ) {
    super(message);
    this.name = 'AccessTokenError';
  }
}

const remoteKeys = new Map<string, JWTVerifyGetKey>();

function keysFor(issuer: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(
      new URL(`${issuer}${AUTH_SERVER_API_BASE_PATH}${AUTH_SERVER_JWKS_PATH}`),
      {
        cooldownDuration: 30_000,
        cacheMaxAge: 10 * 60_000,
      },
    );
    remoteKeys.set(issuer, keys);
  }
  return keys;
}

/**
 * Verifies an access token issued by this authorization server and returns who is calling.
 * Checks signature (only ES256 from the issuer's own key set), issuer, audience and expiry.
 * It does not apply the whitelist or any scope rule: callers do, with {@link isPersonAllowed}.
 * Errors never contain the token.
 */
export async function verifyAccessToken(
  token: string,
  options: VerifyAccessTokenOptions,
): Promise<VerifiedAccessToken> {
  let issuer = options.issuer;
  if (!issuer) {
    const config = loadAuthServerConfig();
    // Kill switch also stops the resource side: fail closed.
    if (!config.enabled) {
      throw new AccessTokenError(
        'auth_server_disabled',
        'Authorization server is off',
      );
    }
    issuer = config.issuer;
  }
  try {
    const { payload } = await jwtVerify(
      token,
      options.keys ?? keysFor(issuer),
      {
        issuer,
        audience: options.audience,
        algorithms: ['ES256'],
        requiredClaims: ['sub', 'exp', 'iat'],
      },
    );
    // Sender-constrained (DPoP or mTLS-bound) tokens: this guard cannot check the proof, so it
    // must not accept the token as a plain bearer token.
    if (payload.cnf !== undefined) throw new Error('sender-constrained token');
    const clientId = (payload.client_id ?? payload.azp) as unknown;
    if (typeof payload.sub !== 'string' || typeof clientId !== 'string') {
      throw new Error('missing claims');
    }
    // Fail closed: a missing, malformed or oversized grant claim is an invalid token.
    const spaceGrants = parseGrantClaim(payload[SPACE_GRANTS_CLAIM]);
    if (spaceGrants === null) throw new Error('invalid space grants');
    return {
      sub: payload.sub,
      clientId,
      spaceGrants,
      clientName: parseClientNameClaim(payload[CLIENT_NAME_CLAIM]),
      caller: parseCallerClaim(payload[CALLER_CLAIM]),
      scopes:
        typeof payload.scope === 'string'
          ? payload.scope.split(' ').filter(Boolean)
          : [],
      aud: Array.isArray(payload.aud)
        ? payload.aud
        : payload.aud
        ? [payload.aud]
        : [],
    };
  } catch (error) {
    // Why it failed, for the operator: library error code, claim name and network cause only.
    // Never the token, never the message text (it can echo claim values).
    const e = error as {
      name?: string;
      code?: string;
      claim?: string;
      cause?: { code?: string };
    };
    console.warn('[auth-server] access token rejected', {
      name: e?.name,
      code: e?.code,
      claim: e?.claim,
      cause: e?.cause?.code,
    });
    throw new AccessTokenError('invalid_token', 'Invalid access token');
  }
}
