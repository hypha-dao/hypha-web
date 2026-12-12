import 'server-only';

import { inArray, sql } from 'drizzle-orm';
import {
  DEFAULT_SOURCE_ENVIRONMENT,
  HYPHA_CHANNEL_ID,
  MAIN_SOURCE_PURPOSE,
  spaces,
} from '@hypha-platform/storage-postgres';
import { connectionFor } from '../data-access/connection';
import type { ServiceActor } from '../data-access/types';
import type { DbConfig } from '../common/server/types';
import type { ChannelSource } from '../data-access/sources/channel-pools';
import { getChannelPools } from '../data-access/sources/instance';
import { CONTROL_PLANE_ACTOR } from './queries';

/** Who checks Space ids against a channel's source: a part of the platform, never a person. */
export const CHANNEL_SPACES_ACTOR: ServiceActor = {
  kind: 'service',
  name: 'channel-spaces',
};

type Row = Record<string, unknown>;

/** The active main source of an active channel in the environment, or null. One query. */
export async function findChannelMainSource(
  channelId: string,
  environment: string = DEFAULT_SOURCE_ENVIRONMENT,
  { db }: DbConfig = { db: connectionFor({ actor: CONTROL_PLANE_ACTOR }) },
): Promise<ChannelSource | null> {
  const result = await db.execute(sql`
    select s.id, s.source_type, s.provider, s.secret_ref, sec.key_id,
           extract(epoch from s.updated_at)::float8 as source_version
      from channels ch
      join channel_sources s
        on s.channel_id = ch.id and s.source_type = 'postgres'
       and s.purpose = ${MAIN_SOURCE_PURPOSE} and s.environment = ${environment}
       and s.status = 'active'
      left join control_plane_secrets sec
        on s.secret_ref like 'enc:%' and sec.id::text = substr(s.secret_ref, 5)
     where ch.id = ${channelId} and ch.status = 'active'
     limit 1`);
  const [row] = ((result as { rows?: Row[] }).rows ?? []) as Row[];
  if (!row) return null;
  return {
    id: String(row.id),
    channelId,
    sourceType: String(row.source_type),
    provider: String(row.provider),
    secretRef: String(row.secret_ref),
    secretKeyId: (row.key_id as string | null) ?? null,
    version: Number(row.source_version),
  };
}

export type OpenChannelDeps = {
  find?: (channelId: string) => Promise<ChannelSource | null>;
  prepare?: (source: ChannelSource) => Promise<void>;
};

/**
 * Makes a channel's data reachable through `connectionFor` for the rest of this request: Hypha
 * always (the app's database); another channel when it is active and its main source opens.
 * False otherwise (never throws), so a caller shows nothing rather than another channel's data.
 */
export async function openChannelSource(
  channelId: string,
  deps: OpenChannelDeps = {},
): Promise<boolean> {
  if (channelId === HYPHA_CHANNEL_ID) return true;
  try {
    const source = await (deps.find ?? ((id) => findChannelMainSource(id)))(
      channelId,
    );
    if (!source) return false;
    await (deps.prepare ?? ((s) => getChannelPools().prepare(s)))(source);
    return true;
  } catch {
    return false;
  }
}

/**
 * The channel's source could not answer whether Spaces exist: the list cannot be checked now
 * (unlike a missing Space, which the person must change). Nothing is stored either way.
 */
export class SpaceCheckUnavailableError extends Error {
  constructor() {
    super('the channel source could not be read');
    this.name = 'SpaceCheckUnavailableError';
  }
}

/**
 * Whether every Space id exists in the channel's own data (the grant table has no foreign key to
 * a Space: a channel's Spaces may live in another database). False when an id is missing there.
 * Throws `SpaceCheckUnavailableError` (and logs it, without the error's text) when the channel's
 * source cannot be reached or does not answer: a list that cannot be checked is not stored.
 */
export async function spacesExistInChannel(
  channelId: string,
  ids: readonly number[],
  deps: OpenChannelDeps = {},
): Promise<boolean> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return true;
  if (!(await openChannelSource(channelId, deps))) {
    console.warn('[spaces] the channel source could not be opened', {
      channelId,
    });
    throw new SpaceCheckUnavailableError();
  }
  try {
    const db = connectionFor({ actor: CHANNEL_SPACES_ACTOR, channelId });
    const found = await db
      .select({ id: spaces.id })
      .from(spaces)
      .where(inArray(spaces.id, unique));
    return found.length === unique.length;
  } catch (error) {
    // An open pool whose database cannot answer: the list cannot be checked now.
    const e = error as { name?: string; code?: string };
    console.warn('[spaces] the channel source did not answer', {
      channelId,
      name: e?.name,
      code: e?.code,
    });
    throw new SpaceCheckUnavailableError();
  }
}
