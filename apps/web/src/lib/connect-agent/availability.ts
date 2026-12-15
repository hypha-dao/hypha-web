import { isPersonAllowed } from '@hypha-platform/auth-server/server';

/**
 * TEMPORARY (pilot, #2717). "Connect your agent" in the main app is shown only to the people who
 * may sign in to the authorization server, so it reuses that server's allowlist
 * (`AUTH_SERVER_ALLOWED_PERSON_IDS`, which holds `people.sub`, the Privy user id).
 *
 * This is v1 app code reading a v2 (authorization server) setting on purpose: nothing here is a
 * client of the authorization server. It goes away, or becomes a normal entitlement, when the
 * feature is open to everyone. Do not build on it.
 *
 * The browser only ever learns "available or not" plus the two public addresses. The allowlist
 * itself never leaves the server, and every refusal looks the same.
 */
export type ConnectAgentAvailability =
  | { available: false }
  | {
      available: true;
      /** The MCP address people paste into their AI app (public). */
      mcpUrl: string;
      /** The authorization server's address, for the connected-apps link (public). */
      authUrl: string;
    };

export const CONNECT_AGENT_UNAVAILABLE: ConnectAgentAvailability = {
  available: false,
};

/** What the check needs from the hosted MCP server's configuration (`getMcpConfig().active`). */
export type ConnectAgentMcp = {
  audience: string;
  issuer: string;
  allowedPersonIds: ReadonlySet<string>;
} | null;

/**
 * Available only while the hosted MCP server is active (the authorization server on, the MCP
 * switched on and the kill switch off) and the person is on the allowlist. An empty allowlist
 * allows nobody.
 */
export function connectAgentAvailability(
  mcp: ConnectAgentMcp,
  personId: string | null | undefined,
): ConnectAgentAvailability {
  if (!mcp) return CONNECT_AGENT_UNAVAILABLE;
  if (!isPersonAllowed({ allowedPersonIds: mcp.allowedPersonIds }, personId)) {
    return CONNECT_AGENT_UNAVAILABLE;
  }
  return { available: true, mcpUrl: mcp.audience, authUrl: mcp.issuer };
}

export type VerifyToken = (
  token: string,
) => Promise<{ ok: true; userId: string } | { ok: false; reason: string }>;

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * `GET /api/v1/people/me/connect-agent`. The same answer (200, unavailable) for a missing or bad
 * token, an unlisted person, a switched-off server and a Hypha channel that is not served, so the
 * route does not tell which applied. A person who is not listed costs no database read: the token
 * check is the only work. For a listed person, `served` says whether the address it would give
 * answers now (#2781 PR 4: the Hypha channel active with its source, its resource row enabled).
 */
export async function handleConnectAgentRequest(
  request: Request,
  deps: {
    verify: VerifyToken;
    mcp: () => ConnectAgentMcp;
    served?: (audience: string) => Promise<boolean>;
  },
): Promise<Response> {
  const respond = (body: ConnectAgentAvailability) =>
    Response.json(body, { status: 200, headers: NO_STORE });

  const mcp = deps.mcp();
  if (!mcp) return respond(CONNECT_AGENT_UNAVAILABLE);

  const token = request.headers.get('Authorization')?.split(' ')[1] || '';
  if (!token) return respond(CONNECT_AGENT_UNAVAILABLE);

  try {
    const verified = await deps.verify(token);
    if (!verified.ok) return respond(CONNECT_AGENT_UNAVAILABLE);
    const availability = connectAgentAvailability(mcp, verified.userId);
    if (
      availability.available &&
      deps.served &&
      !(await deps.served(mcp.audience))
    )
      return respond(CONNECT_AGENT_UNAVAILABLE);
    return respond(availability);
  } catch {
    return respond(CONNECT_AGENT_UNAVAILABLE);
  }
}
