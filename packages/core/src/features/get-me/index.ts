import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import { failure, type Failure } from '../../access/failure';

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
export type Me = {
  sub: string;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  /** Only with `with.address`: the wallet address from the central record, or `null`. */
  address?: `0x${string}` | null;
};

const orNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/**
 * Feature function "get me": who the caller is. Reads no data source: the caller was resolved
 * from the platform and bound to the channel before any feature runs. The person model is being
 * decided (#2787: channel overrides, sign-in without a Hypha profile); those land here, behind the
 * same output.
 */
export async function getMe(
  input: GetMeInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: Me } | Failure> {
  const caller = ctx.actor;
  if (caller.kind !== 'user') {
    return failure('unauthenticated', 'A verified user is required.');
  }
  const { person } = caller;
  const sub = orNull(person.sub);
  if (!sub) {
    return failure('invalid_identity', 'Could not verify your identity.');
  }
  const me: Me = {
    sub,
    slug: orNull(person.slug),
    name: orNull(person.name),
    surname: orNull(person.surname),
    nickname: orNull(person.nickname),
    avatarUrl: orNull(person.avatarUrl),
  };
  if (input.with?.address) me.address = caller.address;
  return { ok: true, data: me };
}
