/**
 * Server-only reads of the platform's control-plane tables (#2781): channels, client profiles,
 * channel sources and grants. The edge resolver (`resolveChannelAccess`) turns a verified token
 * into its channel and opens the channel's source on every request (PR 4).
 */
export {
  CONTROL_PLANE_ACTOR,
  findChannelBySlug,
  findClientRoute,
  type ClientRoute,
  type FindClientRouteOptions,
} from './queries';
export {
  decideChannelAccess,
  findServedChannel,
  readChannelAccess,
  resolveChannelAccess,
  type ChannelAccess,
  type ChannelAccessInput,
  type ChannelAccessRow,
  type ChannelRefusalCode,
  type ResolveChannelDeps,
  type ServedChannel,
} from './resolver';
export {
  CHANNEL_SPACES_ACTOR,
  findChannelMainSource,
  openChannelSource,
  spacesExistInChannel,
  SpaceCheckUnavailableError,
  type OpenChannelDeps,
} from './channel-source';
export {
  HYPHA_CHANNEL_ID,
  HYPHA_CHANNEL_SLUG,
} from '@hypha-platform/storage-postgres';
