import 'server-only';
import {
  loadAuthServerConfig,
  allowedScopesForResource,
  type AuthServerConfig,
  type AuthServerDisabled,
} from '@hypha-platform/auth-server/server';
import { loadMcpConfig, type AuthServerView } from './config';

/**
 * The hosted MCP server's configuration for this server instance, read once. Shared by the MCP
 * route wiring and by the "connect your agent" check, so both see the same switches.
 */
let authServer: AuthServerConfig | AuthServerDisabled | undefined;
let mcpConfig: ReturnType<typeof loadMcpConfig> | undefined;

export function getMcpConfig() {
  const as = (authServer ??= loadAuthServerConfig());
  const view: AuthServerView = as.enabled
    ? {
        enabled: true,
        issuer: as.issuer,
        resources: as.resources,
        allowedPersonIds: as.allowedPersonIds,
        scopesForResource: (resource) => allowedScopesForResource(resource, as),
        writesEnabled: as.mcpWritesEnabled,
      }
    : { enabled: false };
  return (mcpConfig ??= loadMcpConfig(process.env, view));
}
