import { describe, expect, it } from 'vitest';
import { daoProposalsImplementationAddress } from '../../generated';
import { logsEmittedByDaoProposals } from '../dao-proposal-logs';

const DAO = daoProposalsImplementationAddress[8453];
const FOREIGN = '0xfeed000000000000000000000000000000000001';

describe('logsEmittedByDaoProposals', () => {
  it('drops ProposalCreated logs from a foreign emitter', () => {
    const logs = [
      {
        address: FOREIGN,
        topics: ['0x01'] as const,
        data: '0x',
      },
    ];
    expect(logsEmittedByDaoProposals(logs)).toEqual([]);
  });

  it('keeps logs from the DAO proposals contract regardless of address casing', () => {
    const logs = [
      { address: DAO.toUpperCase(), topics: ['0x01'] as const, data: '0x' },
    ];
    expect(logsEmittedByDaoProposals(logs)).toHaveLength(1);
  });
});
