import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { failure, type Failure } from '../../access/failure';
import { toPublicPerson, type PublicPerson } from '../../api-v2/public-profile';

export type GetMeInput = {
  /** Optional blocks. `address`: the person's wallet address, only when asked for. */
  with?: { address?: boolean };
};

/**
 * The signed-in person as this request knows them (K155): the token subject, the only person
 * identifier that crosses a database boundary, and the public profile, which is central (the
 * platform's record). Nothing here is read from or copied into the channel's database; the
 * channel's own row gives only a local id, which never leaves the request. Email and every
 * private column are never part of it.
 */
export type Me = PublicPerson & {
  /** Only with `with.address`: the wallet address from the central record, or `null`. */
  address?: `0x${string}` | null;
};

/**
 * Feature function "get me": who the caller is. Reads no data source: the caller was resolved
 * from the platform and bound to the channel before any feature runs. The person is the one model
 * of every v2 answer (#2787).
 */
export async function getMe(
  input: GetMeInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: Me } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const person = toPublicPerson(caller.person);
  if (!person) {
    return failure('invalid_identity', 'Could not verify your identity.');
  }
  const me: Me = person;
  if (input.with?.address) me.address = caller.address;
  return { ok: true, data: me };
}
