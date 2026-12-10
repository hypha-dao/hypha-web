import 'server-only';

import { findChannelPersonId, findPersonBySub } from '../data-access/people';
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
 * crosses to another database. The numeric id is the platform's own, so it is not called `id`:
 * no feature or query of a channel can take it before `bindCallerToChannel`.
 */
export type PlatformPerson = Omit<UserCaller['person'], 'id' | 'sub'> & {
  sub: string;
  platformId: number;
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
  const { id: platformId, sub: _sub, ...profile } = person;
  return {
    ok: true,
    caller: {
      kind: 'user',
      identity: { ...profile, sub: claims.sub, platformId },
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
 * The caller as one channel knows them (K155). Identity, wallet address, grants and profile stay
 * the platform's; the channel contributes only the id of the person's own row, found by subject.
 * On the Hypha channel the two databases are one, so nothing is read.
 */
export async function bindCallerToChannel(
  { identity, address, via }: PlatformCaller,
  channelId: string,
): Promise<{ ok: true; caller: UserCaller & { via: CallerVia } } | Failure> {
  const { platformId, ...profile } = identity;
  const id = await findChannelPersonId(
    { actor: IDENTITY, channelId },
    { sub: identity.sub, platformId },
  );
  if (id === null)
    return failure(
      'no_profile',
      'You have not taken part in this substrate yet.',
    );
  return {
    ok: true,
    caller: { kind: 'user', person: { ...profile, id }, address, via },
  };
}
