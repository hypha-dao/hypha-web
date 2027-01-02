// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Watcher = {
  eventName: string;
  onLogs: (logs: unknown[]) => Promise<void>;
  unwatch: ReturnType<typeof vi.fn>;
};

const state = vi.hoisted(() => ({
  watchers: [] as Watcher[],
  createEvent: vi.fn(async () => undefined),
  actions: { valid: false },
  applyTokenUpdateAction: vi.fn(async () => undefined),
  deleteTokenUpdateAction: vi.fn(async () => undefined),
}));

vi.mock('@hypha-platform/core/generated', () => ({
  daoProposalsImplementationConfig: {
    address: { 8453: '0xproposals' },
    abi: [],
  },
  daoSpaceFactoryImplementationConfig: {
    address: { 8453: '0xfactory' },
    abi: [],
  },
}));
vi.mock('../governance-chain-id', () => ({ getGovernanceChainId: () => 8453 }));
vi.mock('@hypha-platform/core/client', () => ({
  publicClient: {
    watchContractEvent: (args: {
      eventName: string;
      onLogs: Watcher['onLogs'];
    }) => {
      const unwatch = vi.fn();
      state.watchers.push({
        eventName: args.eventName,
        onLogs: args.onLogs,
        unwatch,
      });
      return unwatch;
    },
  },
  useCreateEvent: () => ({ createEvent: state.createEvent }),
  useSpacesByWeb3Ids: () => ({ spaces: [] }),
}));
vi.mock('../useProposalActions', () => ({
  useProposalActions: () => ({
    fetchProposalActions: async () => [],
    isValidProposalAction: () => state.actions.valid,
  }),
}));
vi.mock('../useTokenManagement', () => ({
  useTokenManagement: () => ({
    fetchTokens: async () => [],
    deleteToken: async () => undefined,
    updateToken: async () => undefined,
    isDeletingToken: false,
    isUpdatingToken: false,
  }),
}));
vi.mock('../useTokenDeploymentWatcher', () => ({
  useTokenDeploymentWatcher: () => ({ setupTokenDeployedWatcher: vi.fn() }),
}));
vi.mock('../extractTokenAddressFromReceipt', () => ({
  extractTokenAddressFromReceipt: async () => null,
}));
vi.mock('../../../server/actions', () => ({
  applyTokenUpdateAction: state.applyTokenUpdateAction,
  deleteTokenUpdateAction: state.deleteTokenUpdateAction,
}));

import { useProposalEvents } from '../useProposalEvents';

/** Without `onProposalCreated` (the vote page): nothing listens for a new proposal. */
const ALL_EVENTS = [
  'ProposalExecuted',
  'ProposalRejected',
  'ProposalExpired',
  'MemberJoined',
];
const ALL_EVENTS_WITH_CREATED = [...ALL_EVENTS, 'ProposalCreated'];
const PROPOSAL = 987_654_321;
const DOCUMENT = 123_456_789;

type Props = Parameters<typeof useProposalEvents>[0];

const live = () => state.watchers.filter((w) => !w.unwatch.mock.calls.length);
const watcher = (eventName: string) => {
  const found = live().find((w) => w.eventName === eventName);
  if (!found) throw new Error(`no live watcher for ${eventName}`);
  return found;
};

describe('useProposalEvents', () => {
  beforeEach(() => {
    state.watchers = [];
    state.actions.valid = false;
    state.createEvent.mockClear();
    state.applyTokenUpdateAction.mockClear();
    state.deleteTokenUpdateAction.mockClear();
  });
  afterEach(cleanup);

  it('starts the four watchers with a handler by default for a signed-in person', () => {
    renderHook(() =>
      useProposalEvents({
        authToken: 'token',
        documentId: DOCUMENT,
        proposalId: PROPOSAL,
      }),
    );
    expect(state.watchers.map((w) => w.eventName)).toEqual(ALL_EVENTS);
  });

  it('starts none without a token', () => {
    renderHook(() =>
      useProposalEvents({ documentId: DOCUMENT, proposalId: PROPOSAL }),
    );
    expect(state.watchers).toEqual([]);
  });

  it('starts none while disabled, all of them once enabled, and stops them again', () => {
    const { rerender } = renderHook(
      (props: Props) => useProposalEvents(props),
      {
        initialProps: {
          authToken: 'token',
          documentId: DOCUMENT,
          proposalId: PROPOSAL,
          enabled: false,
        } as Props,
      },
    );
    expect(state.watchers).toEqual([]);

    rerender({
      authToken: 'token',
      documentId: DOCUMENT,
      proposalId: PROPOSAL,
      enabled: true,
    });
    expect(live().map((w) => w.eventName)).toEqual(ALL_EVENTS);

    rerender({
      authToken: 'token',
      documentId: DOCUMENT,
      proposalId: PROPOSAL,
      enabled: false,
    });
    expect(live()).toEqual([]);
    expect(state.watchers).toHaveLength(4);
  });

  it('watches for a new proposal only for a caller that handles one', () => {
    const { unmount } = renderHook(() =>
      useProposalEvents({
        authToken: 'token',
        onProposalCreated: async () => undefined,
      }),
    );
    expect(live().map((w) => w.eventName)).toEqual(ALL_EVENTS_WITH_CREATED);
    unmount();
    expect(live()).toEqual([]);
  });

  it('keeps the same watchers when the token, ids, symbol or callbacks change', () => {
    const { rerender } = renderHook(
      (props: Props) => useProposalEvents(props),
      {
        initialProps: { authToken: 'token-1' } as Props,
      },
    );
    rerender({
      authToken: 'token-2',
      documentId: DOCUMENT,
      proposalId: PROPOSAL,
      tokenSymbol: 'SYM',
      onProposalExecuted: async () => undefined,
    });
    rerender({
      authToken: 'token-3',
      documentId: DOCUMENT,
      proposalId: PROPOSAL,
      tokenSymbol: 'SYM2',
      onProposalExecuted: async () => undefined,
    });
    expect(state.watchers).toHaveLength(4);
    expect(live()).toHaveLength(4);
  });

  it('stops every watcher on unmount', () => {
    const { unmount } = renderHook(() =>
      useProposalEvents({ authToken: 'token' }),
    );
    unmount();
    expect(live()).toEqual([]);
  });

  it('on execution: runs the latest callback, applies the token update and records the event', async () => {
    const first = vi.fn(async () => undefined);
    const latest = vi.fn(async () => undefined);
    const { rerender } = renderHook(
      (props: Props) => useProposalEvents(props),
      {
        // The document is not loaded yet when the watchers start.
        initialProps: {
          authToken: 'token',
          onProposalExecuted: first,
        } as Props,
      },
    );
    rerender({
      authToken: 'token',
      documentId: DOCUMENT,
      proposalId: PROPOSAL,
      onProposalExecuted: latest,
    });

    await watcher('ProposalExecuted').onLogs([
      { args: { proposalId: BigInt(PROPOSAL) }, transactionHash: '0xhash' },
    ]);

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith('0xhash');
    expect(state.applyTokenUpdateAction).toHaveBeenCalledWith(DOCUMENT, {
      authToken: 'token',
    });
    expect(state.createEvent).toHaveBeenCalledTimes(1);
    expect(state.createEvent).toHaveBeenCalledWith({
      type: 'executeProposal',
      referenceEntity: 'document',
      referenceId: DOCUMENT,
      parameters: {},
    });
  });

  it('ignores the execution of another proposal', async () => {
    const onProposalExecuted = vi.fn(async () => undefined);
    renderHook(() =>
      useProposalEvents({
        authToken: 'token',
        documentId: DOCUMENT,
        proposalId: PROPOSAL,
        onProposalExecuted,
      }),
    );
    await watcher('ProposalExecuted').onLogs([
      { args: { proposalId: 1n }, transactionHash: '0xhash' },
    ]);
    expect(onProposalExecuted).not.toHaveBeenCalled();
    expect(state.createEvent).not.toHaveBeenCalled();
  });

  it.each(['ProposalRejected', 'ProposalExpired'])(
    'on %s: runs the callback, drops the token update and records the rejection',
    async (eventName) => {
      const onProposalRejected = vi.fn(async () => undefined);
      renderHook(() =>
        useProposalEvents({
          authToken: 'token',
          documentId: DOCUMENT,
          proposalId: PROPOSAL,
          onProposalRejected,
        }),
      );
      await watcher(eventName).onLogs([
        { args: { proposalId: BigInt(PROPOSAL) }, transactionHash: '0xhash' },
      ]);
      expect(onProposalRejected).toHaveBeenCalledTimes(1);
      expect(state.deleteTokenUpdateAction).toHaveBeenCalledWith(DOCUMENT, {
        authToken: 'token',
      });
      expect(state.createEvent).toHaveBeenCalledWith({
        type: 'rejectProposal',
        referenceEntity: 'document',
        referenceId: DOCUMENT,
        parameters: {},
      });
    },
  );

  it('does nothing for an execution seen before the document is known', async () => {
    const onProposalExecuted = vi.fn(async () => undefined);
    renderHook(() =>
      useProposalEvents({ authToken: 'token', onProposalExecuted }),
    );
    await watcher('ProposalExecuted').onLogs([
      { args: { proposalId: BigInt(PROPOSAL) }, transactionHash: '0xhash' },
    ]);
    expect(onProposalExecuted).not.toHaveBeenCalled();
    expect(state.createEvent).not.toHaveBeenCalled();
  });

  it('passes a created proposal to the latest callback', async () => {
    const first = vi.fn(async () => undefined);
    const latest = vi.fn(async () => undefined);
    const { rerender } = renderHook(
      (props: Props) => useProposalEvents(props),
      {
        initialProps: { authToken: 'token', onProposalCreated: first } as Props,
      },
    );
    rerender({ authToken: 'token', onProposalCreated: latest });
    await watcher('ProposalCreated').onLogs([
      { args: { creator: '0xcreator', proposalId: 5n, spaceId: 7n } },
    ]);
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith({
      creator: '0xcreator',
      web3ProposalId: 5n,
      web3SpaceId: 7n,
    });
  });
});
