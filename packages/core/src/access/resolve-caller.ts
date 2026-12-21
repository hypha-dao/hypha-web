import 'server-only';

import {
  ensureChannelPerson,
  findChannelPersonId,
  findPersonBySub,
} from '../data-access/people';
import type { ServiceActor } from '../data-access/types';
import type { Caller, CallerVia } from './caller';
import { failure, type Failure } from './failure';

/**
 * Claims of an access token that the authorization server issued and the resource guard
 * already verified (signature, issuer, audience, expiry, whitelist, scope). A union, so a
 * `client` kind (a client acting on its own, E53) can be added without touching callers.
 */
export type VerifiedClaims = {
  kind: 'user';
  /** The person: the token `sub`, which is `people.sub`. */
  sub: string;
  clientId: string | null;
  scopes: string[];
  /** DB space ids the person granted to this client; null/undefined = no restriction. */
  spaceGrants?: number[] | null;
  /** The client's self-declared name (`client_name` claim); unverified. */
  clientName?: string | null;
};

type UserCaller = Extract<Caller, { kind: 'user' }>;

/**
 * Who the person is, from the platform database (K155). The subject is the only thing that
 * crosses to another database, so the platform's numeric id is dropped: a feature or a query of
 * a channel takes the id `bindCallerToChannel` reads there.
 */
export type PlatformPerson = Omit<UserCaller['person'], 'id' | 'sub'> & {
  sub: string;
};

export type PlatformCaller = {
  kind: 'user';
  identity: PlatformPerson;
  address: `0x${string}` | null;
  via: CallerVia;
};

/**
 * The one place a token subject becomes a person. Moving from `people.sub` to another
 * person reference later is a change in this function only.
 */
/** No person is known yet: the lookup runs as the identity service. */
const IDENTITY: ServiceActor = { kind: 'service', name: 'identity' };

async function findPersonForClaims(claims: VerifiedClaims) {
  return findPersonBySub({ actor: IDENTITY }, { sub: claims.sub });
}

/**
 * Build the platform identity from verified claims. There is no Privy bearer in this layer and it
 * never produces a guest. A person without a Hypha profile is a typed failure (a clear
 * tool error), not a guest.
 */
export async function resolveCaller(
  claims: VerifiedClaims,
): Promise<{ ok: true; caller: PlatformCaller } | Failure> {
  const person = await findPersonForClaims(claims);
  if (!person) {
    return failure(
      'no_profile',
      'No Hypha profile exists for this account. Create one in Hypha first.',
    );
  }
  const { id: _id, sub: _sub, ...profile } = person;
  return {
    ok: true,
    caller: {
      kind: 'user',
      identity: { ...profile, sub: claims.sub },
      address: (person.address as `0x${string}` | null | undefined) ?? null,
      via: {
        clientId: claims.clientId,
        scopes: [...claims.scopes],
        spaceGrants: claims.spaceGrants ?? null,
        clientName: claims.clientName ?? null,
      },
    },
  };
}

/**
 * What to do when the person has no row in the channel's database yet:
 * - `create`: add it (subject only). For a request that passed the token, channel, grant and
 *   consent checks: the person's first authorized request there (K155).
 * - `refuse`: `no_profile`, nothing written. For any other read of who the person is there.
 */
export type ChannelPersonMode = 'create' | 'refuse';

/**
 * The caller as one channel knows them (K155). Identity, wallet address, grants and profile stay
 * the platform's; the channel contributes only the id of the person's own row, found by subject.
 */
export async function bindCallerToChannel(
  { identity, address, via }: PlatformCaller,
  channelId: string,
  { onMissing }: { onMissing: ChannelPersonMode },
): Promise<{ ok: true; caller: UserCaller & { via: CallerVia } } | Failure> {
  const request = { actor: IDENTITY, channelId };
  let id = await findChannelPersonId(request, { sub: identity.sub });
  if (id === null && onMissing === 'create') {
    const row = await ensureChannelPerson(request, { sub: identity.sub });
    // Ids only: never the subject or anything of the profile.
    if (row.created)
      console.info('[identity] person row created in the channel', {
        channelId,
        personId: row.id,
      });
    id = row.id;
  }
  if (id === null)
    return failure(
      'no_profile',
      'You have not taken part in this substrate yet.',
    );
  return {
    ok: true,
    caller: {
      kind: 'user',
      person: { ...identity, id },
      address,
      channelId,
      via,
    },
  };
}
