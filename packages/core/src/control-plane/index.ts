/**
 * Server-only reads of the platform's control-plane tables (#2781): channels, client profiles
 * and channel sources. Nothing on a request path uses them yet; the edge resolver (a later
 * change) will turn a verified token's client into its channel and source through
 * `findClientRoute`.
 */
export {
  CONTROL_PLANE_ACTOR,
  findChannelBySlug,
  findClientRoute,
  type ClientRoute,
  type FindClientRouteOptions,
} from './queries';
export {
  HYPHA_CHANNEL_ID,
  HYPHA_CHANNEL_SLUG,
} from '@hypha-platform/storage-postgres';
