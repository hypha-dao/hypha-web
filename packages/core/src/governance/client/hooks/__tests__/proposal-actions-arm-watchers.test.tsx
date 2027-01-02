// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  /** Whether the watchers were on at the moment the transaction was sent. */
  activeWhenSent: [] as boolean[],
  send: (() => Promise.resolve('0xhash')) as () => Promise<string>,
  receiptStatus: 'success',
  isActive: (() => false) as () => boolean,
}));

vi.mock('wagmi', () => ({ useAccount: () => ({ address: '0xme' }) }));
vi.mock('@privy-io/react-auth/smart-wallets', () => {
  const record = () => {
    state.activeWhenSent.push(state.isActive());
    return state.send();
  };
  const client = { sendTransaction: record, writeContract: record };
  return {
    useSmartWallets: () => ({
      client,
      getClientForChain: async () => client,
    }),
  };
});
vi.mock('@hypha-platform/core/generated', () => ({
  daoProposalsImplementationConfig: {
    address: { 8453: '0x0000000000000000000000000000000000000001' },
    abi: [
      {
        type: 'function',
        name: 'vote',
        stateMutability: 'nonpayable',
        inputs: [
          { name: '_proposalId', type: 'uint256' },
          { name: '_support', type: 'bool' },
        ],
        outputs: [],
      },
    ],
  },
}));
vi.mock('../governance-chain-id', () => ({ getGovernanceChainId: () => 8453 }));
vi.mock('../../../../common/web3/governance-public-client', () => ({
  createGovernancePublicClient: () => ({
    waitForTransactionReceipt: async () => ({ status: state.receiptStatus }),
  }),
}));

import { useProposalVoting } from '../useProposalVoting';
import { useWithdrawProposal } from '../useWithdrawProposal';
import {
  PROPOSAL_WATCH_WINDOW_MS,
  isProposalActionActive,
  resetProposalActionActivity,
} from '../proposal-action-activity';

const PROPOSAL = 987_654_321;
let now = 0;

describe('proposal actions start the chain watchers', () => {
  beforeEach(() => {
    // Only the clock the activity store reads: promises, timers and React's
    // scheduler stay real.
    now = Date.parse('2026-01-01T00:00:00Z');
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    resetProposalActionActivity();
    state.activeWhenSent = [];
    state.isActive = () => isProposalActionActive(PROPOSAL);
    state.send = () => Promise.resolve('0xhash');
    state.receiptStatus = 'success';
  });
  afterEach(() => {
    cleanup();
    resetProposalActionActivity();
    vi.restoreAllMocks();
  });

  const expectWindowThenOff = () => {
    expect(isProposalActionActive(PROPOSAL)).toBe(true);
    now += PROPOSAL_WATCH_WINDOW_MS;
    expect(isProposalActionActive(PROPOSAL)).toBe(false);
  };

  it.each(['handleAccept', 'handleReject'] as const)(
    '%s: on before the vote is sent, for a window after it is mined',
    async (method) => {
      const { result } = renderHook(() =>
        useProposalVoting({ proposalId: PROPOSAL }),
      );
      expect(isProposalActionActive(PROPOSAL)).toBe(false);
      await act(async () => {
        await result.current[method]();
      });
      expect(state.activeWhenSent).toEqual([true]);
      expectWindowThenOff();
    },
  );

  it('an expiry check: on before it is sent, for a window after', async () => {
    const { result } = renderHook(() =>
      useProposalVoting({ proposalId: PROPOSAL }),
    );
    await act(async () => {
      await result.current.handleCheckProposalExpiration();
    });
    expect(state.activeWhenSent).toEqual([true]);
    expectWindowThenOff();
  });

  it('a withdrawal: on before it is sent, for a window after', async () => {
    const { result } = renderHook(() =>
      useWithdrawProposal({ proposalId: PROPOSAL }),
    );
    await act(async () => {
      await result.current.withdrawProposal();
    });
    expect(state.activeWhenSent).toEqual([true]);
    expectWindowThenOff();
  });

  it('a failed vote still throws, and the window closes', async () => {
    state.send = () => Promise.reject(new Error('user rejected'));
    const { result } = renderHook(() =>
      useProposalVoting({ proposalId: PROPOSAL }),
    );
    await act(async () => {
      await expect(result.current.handleAccept()).rejects.toThrow(
        'user rejected',
      );
    });
    expectWindowThenOff();
  });

  it('a reverted vote still throws', async () => {
    state.receiptStatus = 'reverted';
    const { result } = renderHook(() =>
      useProposalVoting({ proposalId: PROPOSAL }),
    );
    await act(async () => {
      await expect(result.current.handleAccept()).rejects.toThrow(
        'Vote transaction reverted',
      );
    });
    expectWindowThenOff();
  });
});
