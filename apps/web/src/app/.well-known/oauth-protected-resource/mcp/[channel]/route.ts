import { mcpHandlers } from '../../../../../lib/mcp/wiring';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Protected-resource metadata (RFC 9728) of a channel's MCP URL: `resource` is that URL.
export const GET = mcpHandlers.channelMetadata;
