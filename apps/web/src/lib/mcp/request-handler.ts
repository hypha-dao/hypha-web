import { createMcpHandler } from '@modelcontextprotocol/server';
import type {
  ChannelAccess,
  ChannelAccessInput,
  ServedChannel,
  VerifiedClaims,
} from '@hypha-platform/core/server';
import {
  HYPHA_CHANNEL_SLUG,
  MCP_CHANNEL_PATH,
} from '@hypha-platform/auth-server/server';
import { mcpRoute } from './headers';
import {
  consoleLogger,
  createHyphaMcpServer,
  writeScopeMessage,
  WRITE_TOOL_SCOPES,
  type McpAccess,
  type McpFeatures,
  type ToolCallLog,
} from '@hypha-platform/mcp';
import {
  authorizeRequest,
  type AuthorizeDeps,
  type AuthorizeResult,
  type RateSlot,
  type ResolvedChannel,
  type ResolveResult,
  type Surface,
} from '../authorize-request';
import { MCP_SCOPE, type McpConfig, type McpSurfaceConfig } from './config';

export type McpRequestDeps = {
  getConfig(): McpConfig;
  resolve(claims: VerifiedClaims): Promise<ResolveResult>;
  /**
   * The channel check of `authorizeRequest` (#2781 PR 4): channel, grant (channel, client) and
   * source, as stored now, on every request; opens the channel's source for the request.
   */
  resolveChannel(input: ChannelAccessInput): Promise<ChannelAccess>;
  bindPerson: AuthorizeDeps['bindPerson'];
  /**
   * The scopes this app can finally be granted on the channel (the authorization server's one
   * rule). Asked only when a write scope is missing, never on a normal request. Without it, the
   * channel's ceiling within the resource's scopes is used.
   */
  grantableScopes?(input: {
    clientId: string;
    resource: string;
    ceiling: readonly string[];
  }): Promise<readonly string[]>;
  /** The feature functions, bound to the channel the request resolved to (its data source). */
  featuresFor(channel: ResolvedChannel): McpFeatures;
  /**
   * The channel a URL names, when it is served (active, an active main source, its MCP resource
   * row registered and enabled), or null. Read again on every request, before any token is read:
   * the answer for a suspended channel must not outlive it.
   */
  findServedChannel(input: {
    slug: string;
    resource: string;
  }): Promise<ServedChannel | null>;
  spaceUrl(slug: string): string;
  proposalUrl(spaceSlug: string, proposalSlug: string): string;
  signalUrl(spaceSlug: string, signalSlug: string): string;
  questUrl(spaceSlug: string, questSlug: string): string;
  questTaskUrl(spaceSlug: string, questSlug: string, taskSlug: string): string;
  questDraftUrl(spaceSlug: string, draftId: number): string;
  personUrl(personSlug: string): string;
  chatUrl(roomId: string, messageId?: string): string;
  compassUrl(spaceSlug: string, sectionKey?: string): string;
  compassProposeUrl(spaceSlug: string, sectionKeys?: readonly string[]): string;
  pipelineUrl(spaceSlug: string): string;
  dealUrl(spaceSlug: string, dealId: number): string;
  coreContributorUrl(spaceSlug: string, personSlug: string): string;
  proposalDraftUrl(
    spaceSlug: string,
    proposalType: string,
    draftId: number,
  ): string;
  slot?: RateSlot;
  /** Test seam: the issuer's key set. */
  keys?: AuthorizeDeps['keys'];
  log?: (entry: ToolCallLog) => void;
  deadlineMs?: number;
  /** The platform's post-response hook (Next `after`), for writes that outlive the deadline. */
  keepAlive?: (work: Promise<unknown>) => void;
};

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** One body for every 404 of the MCP URLs: a made-up, inactive or unserved channel look alike. */
const notFound = () => new Response('Not found', { status: 404 });

/**
 * The features of a refused request: never called (every tool answers with the refusal before it
 * would call one), and failing if they were, so a refused request can never reach any data.
 */
const refusedFeatures = new Proxy({} as McpFeatures, {
  get: () => () =>
    Promise.reject(new Error('a refused request runs no feature')),
});

/** The params of a dynamic route (a promise in Next 15). */
type ChannelRouteContext = {
  params: Promise<{ channel: string }>;
};

/** The "temporarily unavailable" answer: server off, kill switch, or not yet enabled (E8). */
const unavailable = () =>
  json(
    503,
    {
      error: 'temporarily_unavailable',
      message: 'MCP is temporarily unavailable.',
    },
    { 'retry-after': '300' },
  );

/** Names of the tools a JSON-RPC request calls (a single message or a batch); none if unreadable. */
async function calledToolNames(request: Request): Promise<string[]> {
  if (request.method !== 'POST') return [];
  let body: unknown;
  try {
    body = await request.clone().json();
  } catch {
    return [];
  }
  const messages = Array.isArray(body) ? body : [body];
  const names: string[] = [];
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    const { method, params } = message as {
      method?: unknown;
      params?: unknown;
    };
    const name = (params as { name?: unknown } | null | undefined)?.name;
    if (method === 'tools/call' && typeof name === 'string') names.push(name);
  }
  return names;
}

/**
 * The write tool a call names whose scope the token lacks, or null. A write tool called with a
 * token that lacks its scope
 * gets an HTTP 403 `insufficient_scope` naming the scopes to ask for (the MCP step-up), not a tool
 * error: the client acts on the status, and may re-authorize. Only while writes are on (otherwise
 * the tool does not exist and the server answers as for any unknown tool).
 */
async function missingWriteScope(
  request: Request,
  access: McpAccess,
): Promise<{ tool: string; scope: string; granted: readonly string[] } | null> {
  if (access.kind !== 'caller') return null;
  const granted = access.caller.via?.scopes ?? [];
  for (const name of await calledToolNames(request)) {
    const needed = (WRITE_TOOL_SCOPES as Record<string, string | undefined>)[
      name
    ];
    if (needed && !granted.includes(needed))
      return { tool: name, scope: needed, granted };
  }
  return null;
}

/**
 * The scopes a step-up asks for: the read scope, every scope the token already holds that this
 * resource accepts, and the missing one. Asking for the missing scope alone would give the app a
 * token without the others (for example `signals:write` lost when it asks for `quests:write`),
 * and it would step up again on its next call of the other kind. In the resource's own order.
 */
export function stepUpScopes(
  supported: readonly string[],
  granted: readonly string[],
  needed: string,
): string[] {
  const wanted = new Set([MCP_SCOPE, ...granted, needed]);
  const out = supported.filter((scope) => wanted.has(scope));
  for (const scope of [MCP_SCOPE, needed]) {
    if (!out.includes(scope)) out.push(scope);
  }
  return out;
}

type McpAccessOf = Extract<AuthorizeResult, { ok: true }>['access'];

/** Whether a missing write scope can be obtained by asking again. */
async function scopeCanBeGranted(
  scope: string,
  input: { clientId: string; resource: string; ceiling: readonly string[] },
  supported: readonly string[],
  grantable: McpRequestDeps['grantableScopes'],
): Promise<boolean> {
  const withinCeiling = supported.filter((s) => input.ceiling.includes(s));
  if (!grantable) return withinCeiling.includes(scope);
  try {
    return (await grantable(input)).includes(scope);
  } catch {
    // The check itself failed: fall back to the channel's own limits, never loop on a guess.
    return withinCeiling.includes(scope);
  }
}

function hostOf(request: Request): string {
  return (
    request.headers.get('host') ?? new URL(request.url).host
  ).toLowerCase();
}

/**
 * Builds the request handlers of the hosted MCP server: the MCP endpoint and the
 * protected-resource metadata, each for a channel's URL (`/mcp/<slug>`) and for the legacy `/mcp`
 * (Hypha's, during the cut-over). Every answer, errors included, carries the response headers
 * (`mcpRoute`); the route files call these and build no response themselves.
 */
export function createMcpRequestHandlers(deps: McpRequestDeps) {
  const unhandled = () => json(500, { error: 'server_error' });
  const wrap = <A extends unknown[]>(
    handler: (...args: A) => Promise<Response>,
  ) => mcpRoute(handler, unhandled);

  type Active = NonNullable<McpConfig['active']>;
  type Target = {
    active: Active;
    channel: string;
    surface: McpSurfaceConfig;
  };
  type Gate = { response: Response } | ({ response?: undefined } & Target);

  /**
   * Entry conditions, the same for the MCP and its metadata, for the legacy URL (`slug` absent)
   * and for a channel's: the host, the switches, then which channel. All of it before any token is
   * read, so nothing about a channel is learned from the auth answers. A channel is served when it
   * is active, has an active main source, and its MCP resource row (the URL's own) is registered
   * and enabled: disabling that row turns MCP off for the channel (K152), with no other flag.
   */
  const gate = async (request: Request, slug?: string): Promise<Gate> => {
    const config = deps.getConfig();
    // 404 on any host but its own: the server does not exist anywhere else.
    if (hostOf(request) !== config.host.toLowerCase())
      return { response: notFound() };
    if (!config.active) return { response: unavailable() };
    const { active } = config;

    if (slug === undefined) {
      // The legacy `/mcp` is Hypha's, while it is on (configured, `MCP_LEGACY_PATH_ENABLED`), and
      // follows Hypha's channel like `/mcp/hypha`: a suspended Hypha stops both. Its own resource
      // row is its switch.
      if (!active.legacyEnabled) return { response: notFound() };
      const hypha = await deps.findServedChannel({
        slug: HYPHA_CHANNEL_SLUG,
        resource: active.audience,
      });
      if (!hypha) return { response: notFound() };
      return {
        active,
        channel: HYPHA_CHANNEL_SLUG,
        surface: {
          audience: active.audience,
          resourceMetadataUrl: active.resourceMetadataUrl,
          scopesSupported: active.scopesSupported,
        },
      };
    }
    // Unknown, not active, without a source and MCP switched off all answer the same 404 (no way
    // to probe which exist). A slug outside the channel slug shape is never looked up.
    // (`MCP_CHANNEL_PATH` holds the `channels_slug_check` shape, as the authorization server.)
    if (!MCP_CHANNEL_PATH.test(`/mcp/${slug}`)) return { response: notFound() };
    const surface = active.forChannel(slug);
    const served = await deps.findServedChannel({
      slug,
      resource: surface.audience,
    });
    if (!served) return { response: notFound() };
    return { active, channel: slug, surface };
  };

  const serveMcp = async (
    request: Request,
    slug?: string,
  ): Promise<Response> => {
    const gated = await gate(request, slug);
    if (gated.response) return gated.response;
    const { active, channel, surface: target } = gated;

    // E22: no CORS, and a browser Origin is not on the (empty) allow-list. Native MCP
    // clients send no Origin.
    if (request.headers.get('origin')) {
      return json(403, { error: 'forbidden_origin' });
    }

    const surface: Surface = {
      audience: target.audience,
      scope: MCP_SCOPE,
      channel,
      allowedScopes: target.scopesSupported,
      resourceMetadataUrl: target.resourceMetadataUrl,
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
    if (!authorized.ok) return authorized.response;
    let access: McpAccessOf = authorized.access;

    if (active.writesEnabled) {
      const needed = await missingWriteScope(request, authorized.access);
      // Asking for more permission only helps when the scope can be granted; otherwise the app
      // would ask again and never get it (the ceiling or the app's kind removes it).
      const canBeGranted =
        needed && authorized.access.kind === 'caller'
          ? await scopeCanBeGranted(
              needed.scope,
              {
                clientId: authorized.clientId,
                resource: target.audience,
                ceiling: authorized.access.channel.ceiling,
              },
              target.scopesSupported,
              deps.grantableScopes,
            )
          : true;
      if (needed && !canBeGranted) {
        // The tool's own audit line records this refusal (once), with who was refused.
        access = {
          kind: 'refused',
          refusal: {
            code: 'scope_not_allowed',
            message:
              'This substrate does not allow this app to write here. Ask the people who run the substrate to allow it.',
          },
          audit:
            authorized.access.kind === 'caller'
              ? {
                  channelId: authorized.access.channel.id,
                  personId: authorized.access.caller.person.id,
                }
              : {},
        };
      } else if (needed) {
        // A refused write still gets its audit line (ids only, never the arguments).
        const person =
          authorized.access.kind === 'caller'
            ? {
                channelId: authorized.access.channel.id,
                personId: authorized.access.caller.person.id,
              }
            : {};
        (deps.log ?? consoleLogger)({
          tool: needed.tool,
          outcome: 'insufficient_scope',
          durationMs: 0,
          clientId: authorized.clientId,
          write: person,
        });
        return json(
          403,
          {
            error: 'insufficient_scope',
            message: writeScopeMessage(needed.scope),
          },
          {
            'www-authenticate': `Bearer error="insufficient_scope", scope="${stepUpScopes(
              target.scopesSupported,
              needed.granted,
              needed.scope,
            ).join(' ')}", resource_metadata="${target.resourceMetadataUrl}"`,
          },
        );
      }
    }

    // The tools read and write in the channel the request resolved to; a refused request calls no
    // feature (every tool answers with the refusal), so it gets no channel.
    const features: McpFeatures =
      access.kind === 'caller'
        ? deps.featuresFor(access.channel)
        : refusedFeatures;
    const handler = createMcpHandler(
      () =>
        createHyphaMcpServer({
          access,
          features,
          spaceUrl: deps.spaceUrl,
          proposalUrl: deps.proposalUrl,
          signalUrl: deps.signalUrl,
          questUrl: deps.questUrl,
          questTaskUrl: deps.questTaskUrl,
          questDraftUrl: deps.questDraftUrl,
          personUrl: deps.personUrl,
          chatUrl: deps.chatUrl,
          compassUrl: deps.compassUrl,
          compassProposeUrl: deps.compassProposeUrl,
          pipelineUrl: deps.pipelineUrl,
          dealUrl: deps.dealUrl,
          coreContributorUrl: deps.coreContributorUrl,
          proposalDraftUrl: deps.proposalDraftUrl,
          log: deps.log ?? consoleLogger,
          deadlineMs: deps.deadlineMs,
          clientId: authorized.clientId,
          writesEnabled: active.writesEnabled,
          keepAlive: deps.keepAlive,
        }),
      // Modern clients only (D34). The default response mode answers in plain JSON unless
      // something is sent before the result, and no tool sends anything mid-call.
      { legacy: 'reject' },
    );
    return handler.fetch(request);
  };

  const serveMetadata = async (
    request: Request,
    slug?: string,
  ): Promise<Response> => {
    const gated = await gate(request, slug);
    if (gated.response) return gated.response;
    const { active, surface } = gated;
    return json(200, {
      // Exactly the URL the document is for (RFC 9728).
      resource: surface.audience,
      authorization_servers: [active.issuer],
      scopes_supported: [...surface.scopesSupported],
      bearer_methods_supported: ['header'],
      resource_name: 'Hypha',
    });
  };

  const slugOf = async (context: ChannelRouteContext) =>
    (await context.params).channel;

  // Legacy `/mcp` and its metadata (Hypha's, during the cut-over).
  const mcp = wrap((request: Request) => serveMcp(request));
  const metadata = wrap((request: Request) => serveMetadata(request));
  // `/mcp/<channel>` and `/.well-known/oauth-protected-resource/mcp/<channel>`.
  const channelMcp = wrap(
    async (request: Request, context: ChannelRouteContext) =>
      serveMcp(request, await slugOf(context)),
  );
  const channelMetadata = wrap(
    async (request: Request, context: ChannelRouteContext) =>
      serveMetadata(request, await slugOf(context)),
  );

  return { mcp, metadata, channelMcp, channelMetadata };
}
