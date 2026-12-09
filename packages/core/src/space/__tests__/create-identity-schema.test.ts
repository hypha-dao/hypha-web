import { describe, expect, it } from 'vitest';
import { schemaCreateSpaceInput } from '../validation';

const base = {
  title: 'Garden',
  description: 'A garden',
  parentId: null,
};
const address = '0xAbCdEf0123456789aBcDeF0123456789ABcdef01';

describe('schemaCreateSpaceInput', () => {
  it('accepts a positive integer id and a valid address', () => {
    expect(
      schemaCreateSpaceInput.safeParse({ ...base, web3SpaceId: 4, address })
        .success,
    ).toBe(true);
  });

  it.each([
    ['a missing id', { address }],
    ['a missing address', { web3SpaceId: 4 }],
    ['a zero id', { web3SpaceId: 0, address }],
    ['a negative id', { web3SpaceId: -1, address }],
    ['a fractional id', { web3SpaceId: 1.5, address }],
    ['a text id', { web3SpaceId: '4', address }],
    ['a malformed address', { web3SpaceId: 4, address: '0x123' }],
    ['an empty address', { web3SpaceId: 4, address: '' }],
    [
      'an address with surrounding spaces',
      { web3SpaceId: 4, address: ` ${address} ` },
    ],
  ])('refuses %s', (_name, identity) => {
    expect(
      schemaCreateSpaceInput.safeParse({ ...base, ...identity }).success,
    ).toBe(false);
  });
});
