import 'server-only';
import {
  createAuthServer,
  createAuthServerHandler,
  createResourceStatusReader,
  loadAuthServerConfig,
  type AuthServer,
  type AuthServerConfig,
  type AuthServerDisabled,
} from '@hypha-platform/auth-server/server';
import { spacesExistInChannel } from '@hypha-platform/core/server';

/**
 * The one place that wires the authorization server into the app. Configuration is read once
 * per server instance; the server (database pool, keys) is built lazily, only for a request that
 * reached the right host on an allowed path.
 */
let config: AuthServerConfig | AuthServerDisabled | undefined;
let server: AuthServer | undefined;

export function getAuthServerConfig(): AuthServerConfig | AuthServerDisabled {
  return (config ??= loadAuthServerConfig());
}

export function getAuthServer(cfg: AuthServerConfig): AuthServer {
  // A Space list on another channel than Hypha is checked against that channel's own source
  // (#2781 PR 4); Hypha's in the authorization server's own database.
  return (server ??= createAuthServer(cfg, { spacesExistInChannel }));
}

let resourceStatus: ((identifier: string) => Promise<boolean>) | undefined;

/**
 * Whether a resource row is registered and enabled on the authorization server: a channel's MCP
 * URL is served only while its row is (#2781 PR 4). Uses the authorization server's pool when this
 * instance built it, otherwise a small one of its own. False when the authorization server is off.
 */
export async function isAuthServerResourceEnabled(
  identifier: string,
): Promise<boolean> {
  const cfg = getAuthServerConfig();
  if (!cfg.enabled) return false;
  resourceStatus ??= createResourceStatusReader(
    cfg.databaseUrl,
    () => server?.pool,
  );
  return resourceStatus(identifier);
}

export const handleAuthServerRequest = createAuthServerHandler(
  getAuthServerConfig,
  getAuthServer,
);
