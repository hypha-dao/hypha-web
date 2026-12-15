import { describe, expect, it } from 'vitest';
import {
  isPersistedWeb3ProposalId,
  persistedWeb3ProposalIdFrom,
} from '../web3-proposal-id';

describe('persisted on-chain proposal id', () => {
  it('accepts a positive safe integer', () => {
    expect(isPersistedWeb3ProposalId(6346)).toBe(true);
    expect(persistedWeb3ProposalIdFrom(6346)).toBe(6346);
    expect(persistedWeb3ProposalIdFrom(6346n)).toBe(6346);
  });

  it('rejects missing or non-positive values so Agreements will not list them', () => {
    expect(isPersistedWeb3ProposalId(null)).toBe(false);
    expect(isPersistedWeb3ProposalId(undefined)).toBe(false);
    expect(isPersistedWeb3ProposalId(0)).toBe(false);
    expect(isPersistedWeb3ProposalId(-1)).toBe(false);
    expect(isPersistedWeb3ProposalId(1.5)).toBe(false);
    expect(persistedWeb3ProposalIdFrom(undefined)).toBeUndefined();
    expect(persistedWeb3ProposalIdFrom(0n)).toBeUndefined();
    expect(persistedWeb3ProposalIdFrom(null)).toBeUndefined();
  });
});
