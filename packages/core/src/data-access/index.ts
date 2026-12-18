/**
 * The data-access boundary (#2745). Features and the access layer reach the database only
 * through the area modules here (`spaces`, `organisation`, `people`, `members`, `proposals`, `signals`,
 * `quests`, `space-context`); each function resolves its connection with `connectionFor` and calls an existing
 * data function unchanged. Unit tests fake these modules; only integration tests use a real
 * database.
 *
 * An edge that still calls a v1 data function directly gets its connection from `connectionFor`
 * and nowhere else.
 */
export * from './types';
export { connectionFor, type Connection } from './connection';
export { isSlugTakenBeyondHypha } from './space-index';
export {
  CHANNEL_POOLS_MAX,
  createChannelPools,
  SourceUnavailableError,
  type ChannelPools,
  type ChannelSource,
  type PoolFillLog,
} from './sources/channel-pools';
export {
  CHANNEL_POOL_MAX,
  neonPooledUrl,
  SOURCE_ADAPTERS,
  type SourceAdapter,
} from './sources/source-port';
