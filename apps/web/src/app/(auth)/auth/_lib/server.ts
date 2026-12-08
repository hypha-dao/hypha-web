import 'server-only';
import {
  createAuthServer,
  createAuthServerHandler,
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

export const handleAuthServerRequest = createAuthServerHandler(
  getAuthServerConfig,
  getAuthServer,
);
