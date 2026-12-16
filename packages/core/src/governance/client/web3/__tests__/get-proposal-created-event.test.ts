import { describe, expect, it } from 'vitest';
import { requireProposalFromLogs } from '../get-proposal-created-event';

describe('requireProposalFromLogs', () => {
  it('fails when the receipt has no ProposalCreated event', () => {
    expect(() => requireProposalFromLogs([])).toThrow(
      'Transaction did not emit ProposalCreated',
    );
  });
});
