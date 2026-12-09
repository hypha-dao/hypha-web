/**
 * Chain reads used by space membership checks. Kept off `@hypha-platform/core/client`
 * so a directory or home shell can ask "is this member?" without loading Matrix.
 */
export { publicClient } from '../common/web3/public-client';
export { isMember } from './client/web3/dao-space-factory/is-member';
export { getMemberSpaces } from './client/web3/dao-space-factory/get-member-spaces';
export { getSpacesForDelegate } from './client/web3/dao-space-factory/get-spaces-for-delegate';
export { getDelegators } from './client/web3/dao-space-factory/get-delegators';
export { getDelegatesForSpace } from './client/web3/dao-space-factory/get-delegates-for-space';
export { getSpaceDetails } from './shared/web3/get-space-details';
export { getSpaceVisibility } from './client/web3/dao-space-factory/get-space-visibility';
