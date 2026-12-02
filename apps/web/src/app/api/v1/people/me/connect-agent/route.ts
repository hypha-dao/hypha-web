import { verifyPrivyAuthToken } from '@hypha-platform/core/server';
import { handleConnectAgentRequest } from '@web/lib/connect-agent/availability';
import { getMcpConfig } from '@web/lib/mcp/instance';

export const dynamic = 'force-dynamic';

/**
 * TEMPORARY pilot gate for the "Connect your agent" button (#2717): says whether the signed-in
 * person may see it, and gives the two public addresses. See `lib/connect-agent/availability.ts`.
 */
export async function GET(request: Request) {
  return handleConnectAgentRequest(request, {
    verify: verifyPrivyAuthToken,
    mcp: () => getMcpConfig().active,
  });
}
