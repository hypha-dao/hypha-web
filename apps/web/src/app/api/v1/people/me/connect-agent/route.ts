import { verifyPrivyAuthToken } from '@hypha-platform/core/server';
import { handleConnectAgentRequest } from '@web/lib/connect-agent/availability';
import { HYPHA_CHANNEL_SLUG } from '@hypha-platform/auth-server/server';
import { getMcpConfig } from '@web/lib/mcp/instance';
import { findServedMcpChannel } from '@web/lib/mcp/wiring';

export const dynamic = 'force-dynamic';

/**
 * TEMPORARY pilot gate for the "Connect your agent" button (#2717): says whether the signed-in
 * person may see it, and gives the two public addresses. See `lib/connect-agent/availability.ts`.
 */
export async function GET(request: Request) {
  return handleConnectAgentRequest(request, {
    verify: verifyPrivyAuthToken,
    // The connector URL people paste is the Hypha channel's own (`/mcp/hypha`), not the legacy `/mcp`.
    mcp: () => {
      const active = getMcpConfig().active;
      if (!active) return null;
      return {
        audience: active.forChannel(HYPHA_CHANNEL_SLUG).audience,
        issuer: active.issuer,
        allowedPersonIds: active.allowedPersonIds,
      };
    },
    // The address answers only while the Hypha channel is served (the MCP route's own check).
    served: async (audience) =>
      (await findServedMcpChannel({
        slug: HYPHA_CHANNEL_SLUG,
        resource: audience,
      })) !== null,
  });
}
