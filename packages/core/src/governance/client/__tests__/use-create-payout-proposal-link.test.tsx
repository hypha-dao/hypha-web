// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const web2 = vi.hoisted(() => ({
  createAgreement: vi.fn(),
  deleteAgreementBySlug: vi.fn(),
  updateAgreementBySlug: vi.fn(),
  resetCreateAgreementMutation: vi.fn(),
  createdAgreement: null as { id?: number; slug?: string | null } | null,
  errorCreateAgreementMutation: null,
}));

const payWeb3 = vi.hoisted(() => ({
  createPayForExpenses: vi.fn(),
  resetCreatePayForExpensesMutation: vi.fn(),
  createdPayForExpenses: null as { proposalId?: number } | null,
  errorCreatePayForExpenses: null as Error | null,
  errorWaitPayForExpensesFromTransaction: null as Error | null,
}));

const deployWeb3 = vi.hoisted(() => ({
  createDeployFunds: vi.fn(),
  resetCreateDeployFundsMutation: vi.fn(),
  createdDeployFunds: null as { proposalId?: number } | null,
  errorCreateDeployFunds: null as Error | null,
  errorWaitDeployFundsFromTransaction: null as Error | null,
}));

const waitForTransactionReceipt = vi.hoisted(() => vi.fn());

const link = vi.hoisted(() => ({
  requireSubmittedTxHash: (txHash: unknown) => {
    if (
      typeof txHash !== 'string' ||
      !txHash.startsWith('0x') ||
      txHash.length < 3
    ) {
      throw new Error('On-chain proposal transaction did not return a hash');
    }
    return txHash as `0x${string}`;
  },
  linkSubmittedProposalToDocument: vi.fn(),
}));

vi.mock('../hooks/useAgreementMutations.web2.rsc', () => ({
  useAgreementMutationsWeb2Rsc: () => web2,
}));

vi.mock('../hooks/usePayForExpensesMutations.web3.rpc', () => ({
  usePayForExpensesMutationsWeb3Rpc: () => payWeb3,
}));

vi.mock('../hooks/useDeployFundsMutations.web3.rpc', () => ({
  useDeployFundsMutationsWeb3Rpc: () => deployWeb3,
}));

vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    waitForTransactionReceipt,
  },
}));

vi.mock('../hooks/useAgreementFileUploads', () => ({
  useAgreementFileUploads: () => ({ upload: vi.fn() }),
  agreementHasMediaToUpload: () => false,
  agreementMediaUpdate: (files: unknown) => files ?? {},
}));

vi.mock('../link-on-chain-proposal', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../link-on-chain-proposal')
  >();
  return {
    ...actual,
    requireSubmittedTxHash: link.requireSubmittedTxHash,
    linkSubmittedProposalToDocument: link.linkSubmittedProposalToDocument,
  };
});

import { useCreatePayForExpensesOrchestrator } from '../hooks/useCreatePayForExpensesOrchestrator';
import { useCreateDeployFundsOrchestrator } from '../hooks/useCreateDeployFundsOrchestrator';

const proposal = {
  title: 'Payout test',
  description: 'Verify the payout publish flow.',
  creatorId: 7,
  spaceId: 3,
  web3SpaceId: 11,
  recipient: '0xAbCdEf0000000000000000000000000000000001',
  payouts: [
    {
      amount: '1',
      token: '0x0000000000000000000000000000000000000001',
    },
  ],
};

const flows = [
  {
    name: 'pay for expenses',
    slug: 'hypha-energy-expenses',
    useFlow: () =>
      useCreatePayForExpensesOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    create: (result: ReturnType<typeof useCreatePayForExpensesOrchestrator>) =>
      result.createPayForExpenses(proposal),
    web3Create: payWeb3.createPayForExpenses,
  },
  {
    name: 'deploy funds',
    slug: 'hypha-energy-deploy',
    useFlow: () =>
      useCreateDeployFundsOrchestrator({
        authToken: 'token',
        config: {} as never,
      }),
    create: (result: ReturnType<typeof useCreateDeployFundsOrchestrator>) =>
      result.createDeployFunds(proposal),
    web3Create: deployWeb3.createDeployFunds,
  },
] as const;

describe.each(flows)('$name after an on-chain proposal', (flow) => {
  beforeEach(() => {
    web2.createAgreement.mockReset();
    web2.deleteAgreementBySlug.mockReset();
    web2.updateAgreementBySlug.mockReset();
    web2.resetCreateAgreementMutation.mockReset();
    web2.createdAgreement = null;
    payWeb3.createPayForExpenses.mockReset();
    payWeb3.resetCreatePayForExpensesMutation.mockReset();
    payWeb3.createdPayForExpenses = null;
    payWeb3.errorCreatePayForExpenses = null;
    payWeb3.errorWaitPayForExpensesFromTransaction = null;
    deployWeb3.createDeployFunds.mockReset();
    deployWeb3.resetCreateDeployFundsMutation.mockReset();
    deployWeb3.createdDeployFunds = null;
    deployWeb3.errorCreateDeployFunds = null;
    deployWeb3.errorWaitDeployFundsFromTransaction = null;
    link.linkSubmittedProposalToDocument.mockReset();
    waitForTransactionReceipt.mockReset();
    waitForTransactionReceipt.mockResolvedValue({
      status: 'success',
      logs: [],
    });
  });

  it('does not persist web3ProposalId until the on-chain id exists', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: flow.slug,
    });
    web2.createdAgreement = {
      id: 6120,
      slug: flow.slug,
    };
    flow.web3Create.mockResolvedValue('0xabc');
    let finishLink: (value: unknown) => void = () => undefined;
    link.linkSubmittedProposalToDocument.mockImplementation(
      ({
        onStart,
        onComplete,
      }: {
        onStart: () => void;
        onComplete: () => void;
      }) =>
        new Promise((resolve) => {
          onStart();
          finishLink = (value: unknown) => {
            onComplete();
            resolve(value);
          };
        }),
    );

    const { result } = renderHook(() => flow.useFlow());

    let createDone = false;
    await act(async () => {
      const pending = flow.create(result.current as never);
      void pending.then(() => {
        createDone = true;
      });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(flow.web3Create).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        pending: {
          slug: flow.slug,
          txHash: '0xabc',
        },
      }),
    );
    expect(createDone).toBe(false);
    expect(result.current.progress).toBeLessThan(100);

    await act(async () => {
      finishLink({ slug: flow.slug, web3ProposalId: 6346 });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createDone).toBe(true);
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });

  it('surfaces a missing ProposalCreated wait error and does not count as success', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: flow.slug,
    });
    web2.createdAgreement = {
      id: 6120,
      slug: flow.slug,
    };
    flow.web3Create.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementation(
      async ({ onError }: { onError: (message: string) => void }) => {
        onError('Transaction did not emit ProposalCreated');
        throw new Error('Transaction did not emit ProposalCreated');
      },
    );

    const { result } = renderHook(() => flow.useFlow());

    await act(async () => {
      await expect(flow.create(result.current as never)).rejects.toThrow(
        'Transaction did not emit ProposalCreated',
      );
    });

    expect(result.current.isError).toBe(true);
    expect(result.current.progress).toBeLessThan(100);
    expect(web2.deleteAgreementBySlug).not.toHaveBeenCalled();
    expect(result.current.pendingOnChainLink).toEqual({
      slug: flow.slug,
      txHash: '0xabc',
    });
  });

  it('retries the link from the submitted hash without a new on-chain transaction', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 6120,
      slug: flow.slug,
    });
    web2.createdAgreement = {
      id: 6120,
      slug: flow.slug,
    };
    flow.web3Create.mockResolvedValue('0xabc');
    link.linkSubmittedProposalToDocument.mockImplementationOnce(
      async ({ onError }: { onError: (message: string) => void }) => {
        onError('Transaction did not emit ProposalCreated');
        throw new Error('Transaction did not emit ProposalCreated');
      },
    );
    link.linkSubmittedProposalToDocument.mockImplementationOnce(
      async ({
        onStart,
        onComplete,
      }: {
        onStart: () => void;
        onComplete: () => void;
      }) => {
        onStart();
        onComplete();
        return {
          slug: flow.slug,
          web3ProposalId: 6346,
        };
      },
    );

    const { result } = renderHook(() => flow.useFlow());

    await act(async () => {
      await expect(flow.create(result.current as never)).rejects.toThrow(
        'Transaction did not emit ProposalCreated',
      );
    });

    await act(async () => {
      await result.current.retryLink();
    });

    expect(flow.web3Create).toHaveBeenCalledTimes(1);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenCalledTimes(2);
    expect(link.linkSubmittedProposalToDocument).toHaveBeenLastCalledWith(
      expect.objectContaining({
        pending: {
          slug: flow.slug,
          txHash: '0xabc',
        },
      }),
    );
    expect(result.current.pendingOnChainLink).toBeNull();
    expect(result.current.isError).toBe(false);
    expect(result.current.progress).toBe(100);
  });

  it('still removes the Web2 agreement when no transaction was submitted', async () => {
    web2.createAgreement.mockResolvedValue({
      id: 44,
      slug: `${flow.slug}-wallet-reject`,
    });
    web2.deleteAgreementBySlug.mockResolvedValue(undefined);
    flow.web3Create.mockRejectedValue(new Error('wallet rejected'));
    const { result } = renderHook(() => flow.useFlow());

    await act(async () => {
      await expect(flow.create(result.current as never)).rejects.toThrow(
        'wallet rejected',
      );
    });

    expect(web2.deleteAgreementBySlug).toHaveBeenCalledWith({
      slug: `${flow.slug}-wallet-reject`,
    });
    expect(link.linkSubmittedProposalToDocument).not.toHaveBeenCalled();
  });
});
