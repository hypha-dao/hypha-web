import {
  withV2Headers,
  type Caller,
  type ChannelAccess,
  type ChannelAccessInput,
  type VerifiedClaims,
} from '@hypha-platform/core/server';
import {
  authorizeRequest,
  type AuthorizeDeps,
  type RateSlot,
  type Refusal,
  type ResolvedChannel,
  type ResolveResult,
  type Surface,
} from '../authorize-request';
import { API_V2_SCOPE, type ApiV2Config } from './config';

export type ApiV2Deps = {
  getConfig(): ApiV2Config;
  /**
   * The API resource's row on the authorization server, read on every request (the API's
   * switch): a disabled row answers 503.
   */
  resourceEnabled(resource: string): Promise<boolean>;
  resolve(claims: VerifiedClaims): Promise<ResolveResult>;
  /** The channel check: the app's own channel, its grant and source, on every request. */
  resolveChannel(input: ChannelAccessInput): Promise<ChannelAccess>;
  bindPerson: AuthorizeDeps['bindPerson'];
  slot?: RateSlot;
  /** Test seam: the issuer's key set. */
  keys?: AuthorizeDeps['keys'];
  log?: (entry: ApiV2Log) => void;
};

/** One line per refused request: codes and ids only, never the token or the person's data. */
export type ApiV2Log = {
  outcome: Refusal['code'];
  clientId?: string;
  channelId?: string;
};

/**
 * What a route handler gets: the request, the person as the channel knows them, the channel, the
 * link base of the authorization server's pages, and for a `POST` the parsed JSON body.
 */
export type ApiV2Context = {
  request: Request;
  caller: Extract<Caller, { kind: 'user' }>;
  channel: ResolvedChannel;
  /** The authorization server's origin: where the person approves an operation. */
  approvalBase: string;
  /** The parsed JSON body of a `POST`; `undefined` for a `GET`. */
  body?: unknown;
};

/** What a route handler returns: a core builder's result, never a response. */
export type ApiV2Result =
  | { ok: true; body: unknown; status?: 200 | 201 }
  | {
      ok: false;
      status: number;
      error: string;
      code: string;
      message?: string;
      retryAfterSeconds?: number;
    };

/** Options of one route: the scope its token must carry (default `spaces:read`). */
export type ApiV2RouteOptions = { scope?: string };

/** The largest JSON body a `POST` accepts, in bytes. */
export const MAX_BODY_BYTES = 16 * 1024;

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const error = (
  status: number,
  body: { error: string; code: string; message?: string },
  headers: Record<string, string> = {},
) => json(status, body, headers);

/** HTTP for each refusal of the authorization entry. */
const REFUSAL_STATUS: Record<
  Refusal['code'],
  { status: number; error: string }
> = {
  no_profile: { status: 403, error: 'A Hypha profile is required' },
  person_required: { status: 403, error: 'A signed-in person is required' },
  channel_inactive: { status: 403, error: 'The channel is not available' },
  grant_missing: { status: 403, error: 'The app is not connected here' },
  grant_inactive: { status: 403, error: 'The app connection is paused' },
  scope_not_allowed: { status: 403, error: 'Not allowed here' },
  rate_limited: { status: 429, error: 'Too many requests' },
  source_unavailable: { status: 503, error: 'Data temporarily unavailable' },
};

export function refusalResponse(refusal: Refusal): Response {
  const { status, error: phrase } = REFUSAL_STATUS[refusal.code];
  return error(
    status,
    { error: phrase, code: refusal.code, message: refusal.message },
    refusal.retryAfterSeconds !== undefined
      ? { 'retry-after': String(refusal.retryAfterSeconds) }
      : {},
  );
}

/**
 * A guard answer (401 or 403 with its `WWW-Authenticate` challenge) in the API's error body: the
 * OAuth error name is also the `code`. Status and challenge unchanged.
 */
async function withCode(response: Response): Promise<Response> {
  let name = 'invalid_token';
  try {
    const body = (await response.clone().json()) as { error?: unknown };
    if (typeof body.error === 'string') name = body.error;
  } catch {
    /* keep the default */
  }
  const headers: Record<string, string> = {};
  const challenge = response.headers.get('www-authenticate');
  if (challenge) headers['www-authenticate'] = challenge;
  return error(response.status, { error: name, code: name }, headers);
}

const notFound = () => error(404, { error: 'Not found', code: 'not_found' });
const unavailable = () =>
  error(
    503,
    {
      error: 'Temporarily unavailable',
      code: 'temporarily_unavailable',
      message: 'The Hypha API is temporarily unavailable.',
    },
    { 'retry-after': '300' },
  );

type RouteContext<P> = { params: Promise<P> };

type BodyRead =
  | { ok: true; value: unknown }
  | { ok: false; response: Response };

/**
 * The JSON body of a `POST`, read after authorization: `application/json` only (415), at most
 * `MAX_BODY_BYTES` (413, also for a stream that runs past it), valid JSON (400).
 */
async function readJsonBody(request: Request): Promise<BodyRead> {
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  if (!/^application\/json(\s*;|$)/.test(type.trim()))
    return {
      ok: false,
      response: error(415, {
        error: 'Unsupported media type',
        code: 'unsupported_media_type',
        message: 'Send the body as application/json.',
      }),
    };
  const tooLarge = (): BodyRead => ({
    ok: false,
    response: error(413, {
      error: 'Body too large',
      code: 'body_too_large',
      message: `The body must be at most ${MAX_BODY_BYTES} bytes.`,
    }),
  });
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooLarge();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return tooLarge();
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return {
      ok: true,
      value: JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(bytes),
      ),
    };
  } catch {
    return {
      ok: false,
      response: error(400, {
        error: 'Invalid body',
        code: 'invalid_body',
        message: 'The body is not valid JSON.',
      }),
    };
  }
}

/**
 * Builds the one route helper of the integration API v2. Every route goes through it, in a
 * fixed order a route cannot skip: the API exists here (404) and is switched on (503), then the
 * authorization entry with the API surface (token and audience, scope, caller, the app's own
 * channel and its grant, the person's row in the channel, created at the first authorized
 * request; rate slot), then the route's builder with the resolved person and channel. Every
 * response carries the v2 headers (`private, no-store`, `Vary: Authorization`), whatever path
 * produced it.
 */
export function createApiV2(deps: ApiV2Deps) {
  const log =
    deps.log ?? ((entry: ApiV2Log) => console.info('[api-v2] refused', entry));

  const serve = async <P>(
    request: Request,
    params: P,
    handler: (ctx: ApiV2Context, params: P) => Promise<ApiV2Result>,
    options: ApiV2RouteOptions & { body: boolean },
  ): Promise<Response> => {
    const { active } = deps.getConfig();
    if (!active) return notFound();
    if (!(await deps.resourceEnabled(active.audience))) return unavailable();

    const surface: Surface = {
      audience: active.audience,
      scope: options.scope ?? API_V2_SCOPE,
      // No channel in the URL: the request is served on the app's own channel.
      allowedScopes: active.allowedScopes,
      resourceMetadataUrl: active.resourceMetadataUrl,
    };
    const authorized = await authorizeRequest(request, surface, {
      config: {
        issuer: active.issuer,
        allowedPersonIds: active.allowedPersonIds,
      },
      keys: deps.keys,
      resolve: deps.resolve,
      resolveChannel: deps.resolveChannel,
      bindPerson: deps.bindPerson,
      slot: deps.slot,
    });
    if (!authorized.ok) return withCode(authorized.response);
    const { access } = authorized;
    if (access.kind === 'refused') {
      log({
        outcome: access.refusal.code,
        clientId: authorized.clientId,
        channelId: access.audit?.channelId,
      });
      return refusalResponse(access.refusal);
    }

    let body: unknown;
    if (options.body) {
      const read = await readJsonBody(request);
      if (!read.ok) return read.response;
      body = read.value;
    }

    const result = await handler(
      {
        request,
        caller: access.caller,
        channel: access.channel,
        approvalBase: active.issuer,
        ...(options.body ? { body } : {}),
      },
      params,
    );
    if (!result.ok) {
      const {
        status,
        error: phrase,
        code,
        message,
        retryAfterSeconds,
      } = result;
      return error(
        status,
        {
          error: phrase,
          code,
          ...(message ? { message } : {}),
        },
        retryAfterSeconds !== undefined
          ? { 'retry-after': String(retryAfterSeconds) }
          : {},
      );
    }
    return json(result.status ?? 200, result.body);
  };

  const unhandled = (cause: unknown) => {
    const e = cause as { name?: string; code?: string };
    console.error('[api-v2] unhandled error', { name: e?.name, code: e?.code });
    return error(500, { error: 'Internal error', code: 'server_error' });
  };

  const build = <P>(
    handler: (ctx: ApiV2Context, params: P) => Promise<ApiV2Result>,
    options: ApiV2RouteOptions & { body: boolean },
  ) =>
    withV2Headers(
      // The context is required: Next's build rejects a route export whose second argument
      // can be undefined.
      async (request: Request, context: RouteContext<P>) =>
        serve(request, ((await context.params) ?? {}) as P, handler, options),
      unhandled,
    );

  /**
   * A route's `GET`: the handler gets the person, the channel and the URL's params. The token
   * must carry the route's scope (default `spaces:read`), within the grant's ceiling.
   */
  function get<P = Record<string, never>>(
    handler: (ctx: ApiV2Context, params: P) => Promise<ApiV2Result>,
    options: ApiV2RouteOptions = {},
  ) {
    return build(handler, { ...options, body: false });
  }

  /**
   * A route's `POST`: as a `GET`, plus the JSON body, read only once the request is authorized. With
   * `body: false` the route takes none, and one that is sent is not read.
   */
  function post<P = Record<string, never>>(
    handler: (ctx: ApiV2Context, params: P) => Promise<ApiV2Result>,
    options: ApiV2RouteOptions & { body?: boolean } = {},
  ) {
    return build(handler, { ...options, body: options.body ?? true });
  }

  /**
   * The protected-resource metadata (RFC 9728): public, no token. 404 while the API does not exist
   * here and on any host but the resource's own (a client refuses a document whose `resource` is
   * not the address it started from); 503 while the API is switched off, as its routes.
   */
  const metadata = withV2Headers(async (request: Request) => {
    const { active } = deps.getConfig();
    const host = (
      request.headers.get('host') ?? new URL(request.url).host
    ).toLowerCase();
    if (!active || host !== active.host) return notFound();
    if (!(await deps.resourceEnabled(active.audience))) return unavailable();
    return json(200, {
      resource: active.audience,
      authorization_servers: [active.issuer],
      scopes_supported: [...active.scopesSupported],
      bearer_methods_supported: ['header'],
      resource_name: 'Hypha',
    });
  }, unhandled);

  return { route: Object.assign(get, { post }), metadata };
}
