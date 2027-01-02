import { describe, expect, it } from 'vitest';
import { proposalNeedsDbTokens } from '../proposal-needs-db-tokens';

/** On-chain details as decoded for a proposal that touches no token. */
const plain = {
  tokens: [],
  updateTokenData: {},
  redeemTokensData: {},
  tokenBackingVaultData: {},
  spaceTokenPurchaseData: undefined,
};

describe('proposalNeedsDbTokens', () => {
  it('is false for a proposal that shows no token', () => {
    expect(
      proposalNeedsDbTokens({ label: 'Compass', proposalDetails: plain }),
    ).toBe(false);
    expect(
      proposalNeedsDbTokens({ label: '', proposalDetails: undefined }),
    ).toBe(false);
    expect(
      proposalNeedsDbTokens({
        label: 'Token Purchase',
        proposalDetails: plain,
      }),
    ).toBe(false);
  });

  it('is true before the chain answers for the labels that need the list anyway', () => {
    expect(
      proposalNeedsDbTokens({ label: 'Exchange', proposalDetails: undefined }),
    ).toBe(true);
    expect(
      proposalNeedsDbTokens({
        label: 'Issue New Token',
        proposalDetails: undefined,
      }),
    ).toBe(true);
  });

  it.each([
    ['a token to issue', { tokens: [{ symbol: 'ABC' }] }],
    ['a token update', { updateTokenData: { address: '0xtoken' } }],
    ['a redemption', { redeemTokensData: { amount: 5n, token: '0xtoken' } }],
    ['a backing vault', { tokenBackingVaultData: { spaceToken: '0xtoken' } }],
    [
      'a backing vault setting',
      { tokenBackingVaultData: { enableRedemption: false } },
    ],
  ])('is true for %s', (_name, details) => {
    expect(
      proposalNeedsDbTokens({
        label: 'Anything',
        proposalDetails: { ...plain, ...details },
      }),
    ).toBe(true);
  });

  it('is true for a token purchase once its data is decoded', () => {
    expect(
      proposalNeedsDbTokens({
        label: 'Token Purchase',
        proposalDetails: {
          ...plain,
          spaceTokenPurchaseData: { tokenAddress: '0xtoken' },
        },
      }),
    ).toBe(true);
  });

  it('ignores a half-decoded redemption and an empty vault', () => {
    expect(
      proposalNeedsDbTokens({
        label: 'Anything',
        proposalDetails: {
          ...plain,
          redeemTokensData: { amount: 5n },
          tokenBackingVaultData: { spaceToken: undefined },
        },
      }),
    ).toBe(false);
  });
});
