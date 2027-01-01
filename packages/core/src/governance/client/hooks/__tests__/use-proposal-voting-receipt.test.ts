import { describe, expect, it } from 'vitest';

import { assertVoteReceiptSucceeded } from '../useProposalVoting';

describe('assertVoteReceiptSucceeded', () => {
  it('accepts a successful receipt', () => {
    expect(() =>
      assertVoteReceiptSucceeded({ status: 'success' }),
    ).not.toThrow();
  });

  it('rejects a reverted receipt so the vote is not reported as cast', () => {
    expect(() => assertVoteReceiptSucceeded({ status: 'reverted' })).toThrow(
      'Vote transaction reverted',
    );
  });
});
