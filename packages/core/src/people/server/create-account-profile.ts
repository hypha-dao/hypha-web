import { randomInt } from 'node:crypto';
import { z } from 'zod';
import type { Person as DbPerson } from '@hypha-platform/storage-postgres';
import { findPrivySmartWalletAddress } from '../../common/server/privy-smart-wallet';
import { findPrivyVerifiedEmail } from '../../common/server/privy-verified-email';
import type { DbConfig } from '../../common/server/types';
import { storableText } from '../../common/storable-text';
import { nicknameCandidates, slugFromNickname } from '../nickname';
import {
  claimPersonWithoutAccount,
  findPeopleByEmail,
  findPeopleByWallet,
  findPersonRowBySub,
  findTakenSlugs,
  insertPersonIfFree,
} from './account-profile-store';
import { bindSignupWallet, isSameWalletAddress } from './signup-wallet';

/** What the caller needs to know about the profile. Never the email or the wallet. */
export type AccountProfile = {
  id: number;
  slug: string | null;
  nickname: string | null;
  name: string | null;
};

export type AccountProfileErrorCode =
  | 'invalid_profile'
  | 'account_lookup_failed'
  | 'email_required'
  | 'email_taken'
  | 'wallet_not_ready'
  | 'wallet_mismatch'
  | 'wallet_taken';

export type AccountProfileResult =
  | { ok: true; value: { created: boolean; profile: AccountProfile } }
  | { ok: false; error: AccountProfileErrorCode };

const nameSchema = z
  .string()
  .transform(storableText)
  .pipe(z.string().trim().min(1).max(100));

/** Other keys are dropped, `email` included: it is read from the verified account. */
const bodySchema = z.object({
  firstName: nameSchema,
  lastName: nameSchema,
  /** Only checked against the wallet linked to the account, never stored. */
  address: z.string().trim().max(100).optional(),
});

const done = (person: DbPerson, created: boolean): AccountProfileResult => ({
  ok: true,
  value: {
    created,
    profile: {
      id: person.id,
      slug: person.slug,
      nickname: person.nickname,
      name: person.name,
    },
  },
});

const fail = (error: AccountProfileErrorCode): AccountProfileResult => ({
  ok: false,
  error,
});

/** The free nicknames for a name, best first. */
async function freeNicknames(
  firstName: string,
  { db }: DbConfig,
): Promise<string[]> {
  const candidates = nicknameCandidates(firstName, () =>
    String(randomInt(1000, 10_000)),
  );
  const taken = await findTakenSlugs(candidates.map(slugFromNickname), { db });
  return candidates.filter(
    (nickname) => !taken.has(slugFromNickname(nickname)),
  );
}

/** The nickname and address of a stored profile, keeping what it has. Null when none is free. */
async function completeHandle(
  { nickname, slug }: DbPerson,
  firstName: string,
  { db }: DbConfig,
): Promise<{ nickname: string; slug: string } | null> {
  const own = nickname?.trim();
  if (slug?.trim()) return { nickname: own || slug, slug };
  if (own) {
    const wanted = slugFromNickname(own);
    const taken = await findTakenSlugs([wanted], { db });
    if (!taken.has(wanted)) return { nickname: own, slug: wanted };
  }
  const [free] = await freeNicknames(own || firstName, { db });
  return free ? { nickname: free, slug: slugFromNickname(free) } : null;
}

/**
 * Give a signed-in account its Hypha profile, from a first and last name (#3087). `sub` must come
 * from a verified token; the email and the wallet are read from that account.
 *
 *   - An account that has a profile gets it back unchanged, whatever the body says.
 *   - A profile with the account's verified email and no account belongs to this person: older
 *     sign-ups could be stored without one. It is attached to the account, and only what it
 *     lacks is filled in. `saveSignupProfile` attaches such a profile too.
 *   - Otherwise a new profile is made, with a free nickname from the first name. The
 *     orientation stays empty.
 *
 * Safe to repeat, also at the same time: one account never ends with two profiles.
 */
export async function createAccountProfile(
  { sub, body }: { sub: string; body: unknown },
  { db }: DbConfig,
): Promise<AccountProfileResult> {
  const existing = await findPersonRowBySub(sub, { db });
  if (existing) return done(existing, false);

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return fail('invalid_profile');
  const { firstName, lastName, address: submitted } = parsed.data;

  const [account, linked] = await Promise.all([
    findPrivyVerifiedEmail(sub),
    findPrivySmartWalletAddress(sub),
  ]);
  if (!account.ok || !linked.ok) return fail('account_lookup_failed');
  const { email } = account;
  if (!email) return fail('email_required');

  // Each round starts from what is stored now, because a lost race can be about any of the
  // unique values: the account, the email, the wallet or the nickname.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const own = await findPersonRowBySub(sub, { db });
    if (own) return done(own, false);

    // A row found by email or wallet can also be this account's own, from a request that
    // finished after the read above.
    const sameEmail = await findPeopleByEmail(email, { db });
    const raced = sameEmail.find((person) => person.sub === sub);
    if (raced) return done(raced, false);
    // Before the wallet: waiting for one would not help here.
    if (sameEmail.some((person) => person.sub !== null)) {
      return fail('email_taken');
    }
    const wallet = bindSignupWallet({ submitted, linked: linked.address });
    if (!wallet.ok) return fail(wallet.error);

    const holders = await findPeopleByWallet(wallet.address, { db });
    const racedHolder = holders.find((person) => person.sub === sub);
    if (racedHolder) return done(racedHolder, false);
    // Of several, the one that already holds the wallet.
    const unowned =
      sameEmail.find((person) => holders.some(({ id }) => id === person.id)) ??
      sameEmail[0];
    if (holders.some(({ id }) => id !== unowned?.id)) {
      return fail('wallet_taken');
    }

    if (unowned) {
      if (
        unowned.address?.trim() &&
        !isSameWalletAddress(unowned.address, wallet.address)
      ) {
        return fail('wallet_mismatch');
      }
      const handle = await completeHandle(unowned, firstName, { db });
      if (!handle) continue;
      const claimed = await claimPersonWithoutAccount(
        {
          id: unowned.id,
          sub,
          // The same wallet, in the form the app looks people up by.
          address: wallet.address,
          name: unowned.name?.trim() || firstName,
          surname: unowned.surname?.trim() || lastName,
          ...handle,
        },
        { db },
      );
      if (claimed) return done(claimed, false);
      continue;
    }

    const [nickname] = await freeNicknames(firstName, { db });
    if (!nickname) continue;
    const created = await insertPersonIfFree(
      {
        sub,
        email,
        address: wallet.address,
        name: firstName,
        surname: lastName,
        nickname,
        slug: slugFromNickname(nickname),
      },
      { db },
    );
    if (created) return done(created, true);
  }
  throw new Error('The profile kept losing the race for a unique value');
}
