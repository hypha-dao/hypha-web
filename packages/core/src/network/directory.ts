/**
 * Network directory helpers that do not pull the client barrel.
 * The directory is the first route after `/`, so this module must stay free of
 * Matrix, chat, and the rest of `@hypha-platform/core/client`.
 */
export {
  CATEGORY_GROUPS,
  collapseCategoriesToGroups,
  getCategoryGroupLabel,
  spaceMatchesCategoryGroups,
} from '../categories/groups';
export type { CategoryGroupId } from '../categories/groups';
export { SPACE_ORDERS } from '../categories/types';
export type { Category, SpaceFlags, SpaceOrder } from '../categories/types';
export { isSpaceArchived, sortSpacesByOrder } from '../space/utils';
export type { Space } from '../space/types';
export { resolveSpaceMapPin } from '../geo/map-pin';
export { hasSpaceMapLocation, parseCoordinateInput } from '../geo/location';
export { geocodeResponseSchema } from '../geo/validation';
export { splitTokensByNetworkSpaces } from '../space/network-growth';
export type { NetworkGrowth } from '../space/network-growth';
export {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
} from '../assets/constant';
export { CAPITALS, parseCapitalKeys } from './capitals';
export type { CapitalKey } from './capitals';
export type { Address } from '../governance/types';
