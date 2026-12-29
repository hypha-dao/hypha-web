import { describe, expect, it } from 'vitest';

import {
  hyphaEnergyDeviceIdsQuery,
  parseHyphaCommunityUsers,
  resolveHyphaCommunityUser,
} from '../hypha-energy-users';

const SOFIA_ID = 'fd314bbf-e453-45fb-8ca5-04c95e4bcdb8';
const ALEX_ID = '66230d13-baf9-4927-b951-9b44621116d7';
const MARIEKE_ID = 'aa000000-e453-45fb-8ca5-04c95e4bcdb8';
const SOFIA_WALLET = '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732';

const USERS_BODY = [
  {
    id: SOFIA_ID,
    fullName: 'Sofia Costa',
    meterId: 1,
    walletAddress: SOFIA_WALLET,
  },
  {
    id: ALEX_ID,
    fullName: 'Alex Prate',
    meterId: 11,
    walletAddress: null,
  },
  {
    id: MARIEKE_ID,
    fullName: 'Marieke Post',
    meterId: 1,
    walletAddress: null,
  },
];

describe('parseHyphaCommunityUsers', () => {
  it('reads id, meterId, and walletAddress from the live array', () => {
    expect(parseHyphaCommunityUsers(USERS_BODY)).toEqual([
      {
        id: SOFIA_ID,
        fullName: 'Sofia Costa',
        meterId: 1,
        walletAddress: SOFIA_WALLET.toLowerCase(),
      },
      {
        id: ALEX_ID,
        fullName: 'Alex Prate',
        meterId: 11,
        walletAddress: null,
      },
      {
        id: MARIEKE_ID,
        fullName: 'Marieke Post',
        meterId: 1,
        walletAddress: null,
      },
    ]);
  });

  it('unwraps a { data } envelope and ignores rows without an id', () => {
    expect(
      parseHyphaCommunityUsers({
        data: [
          { id: SOFIA_ID, meterId: 1, walletAddress: SOFIA_WALLET },
          { meterId: 99, walletAddress: '0xabc' },
        ],
      }),
    ).toEqual([
      {
        id: SOFIA_ID,
        meterId: 1,
        walletAddress: SOFIA_WALLET.toLowerCase(),
      },
    ]);
  });

  it('returns an empty list for a malformed body', () => {
    expect(parseHyphaCommunityUsers('not-json-object')).toEqual([]);
    expect(parseHyphaCommunityUsers(null)).toEqual([]);
    expect(parseHyphaCommunityUsers({ users: USERS_BODY })).toEqual([]);
  });
});

describe('resolveHyphaCommunityUser', () => {
  const users = parseHyphaCommunityUsers(USERS_BODY);

  it('matches a wallet case-insensitively', () => {
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: SOFIA_WALLET,
        deviceIds: [99],
      })?.id,
    ).toBe(SOFIA_ID);
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: SOFIA_WALLET.toLowerCase(),
      })?.id,
    ).toBe(SOFIA_ID);
  });

  it('falls back to meterId when walletAddress is null', () => {
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: '0x1111111111111111111111111111111111111111',
        deviceIds: [11],
      })?.id,
    ).toBe(ALEX_ID);
    expect(
      resolveHyphaCommunityUser({
        users: users.filter((user) => user.id === MARIEKE_ID),
        wallet: '0x2222222222222222222222222222222222222222',
        deviceIds: [1],
      })?.id,
    ).toBe(MARIEKE_ID);
  });

  it('resolves the user with meterId 1 from deviceIds [1] when the wallet is null', () => {
    expect(
      resolveHyphaCommunityUser({
        users: users.filter((user) => user.id !== SOFIA_ID),
        wallet: null,
        deviceIds: [1],
      }),
    ).toEqual({
      id: MARIEKE_ID,
      fullName: 'Marieke Post',
      meterId: 1,
      walletAddress: null,
    });
  });

  it('prefers wallet over meterId when both could match', () => {
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: SOFIA_WALLET,
        deviceIds: [11],
      })?.id,
    ).toBe(SOFIA_ID);
  });

  it('returns null when neither wallet nor meter matches', () => {
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: '0x1111111111111111111111111111111111111111',
        deviceIds: [987_654_321],
      }),
    ).toBeNull();
    expect(
      resolveHyphaCommunityUser({
        users,
        wallet: null,
        deviceIds: null,
      }),
    ).toBeNull();
  });
});

describe('hyphaEnergyDeviceIdsQuery', () => {
  it('parses unique positive meter ids from the query string', () => {
    expect(hyphaEnergyDeviceIdsQuery('11,1,11')).toEqual([1, 11]);
    expect(hyphaEnergyDeviceIdsQuery('  1  2 ')).toEqual([1, 2]);
    expect(hyphaEnergyDeviceIdsQuery('0,-1,abc')).toBeUndefined();
    expect(hyphaEnergyDeviceIdsQuery('')).toBeUndefined();
  });
});
