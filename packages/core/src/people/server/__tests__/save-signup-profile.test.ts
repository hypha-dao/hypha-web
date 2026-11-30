import { describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/storage-postgres', () => {
  const table = (name: string) =>
    new Proxy({}, { get: (_t, key) => `${name}.${String(key)}` });
  return {
    people: table('people'),
    memberships: table('memberships'),
    spaces: table('spaces'),
    documents: table('documents'),
  };
});

import { saveSignupProfile } from '../mutations';
import { WALLET_ADDRESS_CHANGE_ERROR } from '../signup-wallet';
import type { Person } from '../../types';

const WALLET = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const OTHER = '0x1111111111111111111111111111111111111111';
const SUB = 'did:privy:person';

function storedRow(address: string | null) {
  return {
    id: 7,
    slug: 'ada',
    name: 'Ada',
    surname: 'Lovelace',
    nickname: 'ada',
    email: 'ada@example.org',
    address,
    links: [],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };
}

/**
 * Stand-in for the Drizzle chains `saveSignupProfile` uses on a re-submit:
 * the lookup by account id, the full-row read, then the update.
 */
function fakeDb(stored: ReturnType<typeof storedRow>) {
  const selects = [[{ id: stored.id, sub: SUB }], [stored]];
  const updates: Record<string, unknown>[] = [];
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => selects.shift() ?? [] }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => {
        updates.push(values);
        return {
          where: () => ({
            returning: async () => [{ ...stored, ...values }],
          }),
        };
      },
    }),
  };
  return { db: db as never, updates };
}

const submit = (address: string | undefined): Person & { sub: string } =>
  ({
    name: 'Ada',
    surname: 'Lovelace',
    nickname: 'ada',
    email: 'ada@example.org',
    address,
    sub: SUB,
  } as Person & { sub: string });

describe('saveSignupProfile re-submit and the wallet address', () => {
  it('refuses to move a profile to a different wallet', async () => {
    const { db, updates } = fakeDb(storedRow(WALLET));
    await expect(saveSignupProfile(submit(OTHER), { db })).rejects.toThrow(
      WALLET_ADDRESS_CHANGE_ERROR,
    );
    expect(updates).toHaveLength(0);
  });

  it('accepts the same wallet in another letter case', async () => {
    const { db, updates } = fakeDb(storedRow(WALLET));
    await saveSignupProfile(submit(WALLET.toLowerCase()), { db });
    expect(updates).toHaveLength(1);
  });

  it('accepts the same wallet when the stored form has no 0x prefix', async () => {
    const { db, updates } = fakeDb(storedRow(WALLET.slice(2)));
    await saveSignupProfile(submit(WALLET), { db });
    expect(updates[0]).toMatchObject({ address: WALLET });
  });

  it('fills the wallet on a profile that had none', async () => {
    const { db, updates } = fakeDb(storedRow(null));
    await saveSignupProfile(submit(WALLET), { db });
    expect(updates[0]).toMatchObject({ address: WALLET });
  });

  it('keeps the stored wallet when none is submitted', async () => {
    const { db, updates } = fakeDb(storedRow(WALLET));
    await saveSignupProfile(submit(undefined), { db });
    expect(updates[0]).toMatchObject({ address: WALLET });
  });
});
