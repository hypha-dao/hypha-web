import { mcpHandlers } from '../../../lib/mcp/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Hosted MCP server of a channel, at `/mcp/<channel slug>` (#2781, K145). Same rules as `/mcp`:
// its own host (404 elsewhere), off unless MCP_SERVER_ENABLED is "true", and every response
// carries the response headers (K20): methods are exported through the handler wrapper and this
// file builds no response itself. Which channels answer is decided in the handler.
export const GET = mcpHandlers.channelMcp;
export const POST = mcpHandlers.channelMcp;
export const DELETE = mcpHandlers.channelMcp;
