// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SpaceNotOnChainError } from '../space-not-on-chain';

const mocks = vi.hoisted(() => {
  const web2 = {
    createAgreement: vi.fn(),
    deleteAgreementBySlug: vi.fn(),
    updateAgreementBySlug: vi.fn(),
    resetCreateAgreementMutation: vi.fn(),
    createdAgreement: null,
    errorCreateAgreementMutation: null,
  };
  const web3Send = vi.fn();
  const web3 = (method: string) => () => ({ [method]: web3Send });
  return { web2, web3, web3Send };
});

vi.mock('server-only', () => ({}));
vi.mock('../../../common/web3/public-client', () => ({
  publicClient: {
    waitForTransactionReceipt: vi.fn().mockResolvedValue({ logs: [] }),
  },
}));
vi.mock('../web3', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../web3')>()),
  getProposalFromLogs: () => ({ proposalId: 5n }),
  requireProposalFromLogs: () => ({ proposalId: 5n }),
}));

vi.mock('../link-on-chain-proposal', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../link-on-chain-proposal')
  >();
  return {
    ...actual,
    requireSubmittedTxHash: (txHash: unknown) =>
      typeof txHash === 'string' && txHash.startsWith('0x') ? txHash : '0xabc',
    linkSubmittedProposalToDocument: vi.fn(
      async ({
        onStart,
        onComplete,
      }: {
        onStart: () => void;
        onComplete: () => void;
      }) => {
        onStart();
        onComplete();
        return { web3ProposalId: 5 };
      },
    ),
  };
});
vi.mock('../hooks/useAgreementMutations.web2.rsc', () => ({
  useAgreementMutationsWeb2Rsc: () => mocks.web2,
}));
vi.mock('../hooks/useAgreementFileUploads', () => ({
  useAgreementFileUploads: () => ({ upload: vi.fn() }),
  agreementHasMediaToUpload: () => false,
  agreementMediaUpdate: (files: unknown) => files ?? {},
}));
vi.mock('../hooks/useTokenFileUploads', () => ({
  useTokenFileUploads: () => ({ upload: vi.fn() }),
}));
vi.mock('../hooks/useTokenMutationWeb2.rsc', () => ({
  useTokenMutationsWeb2Rsc: () => ({
    createToken: vi.fn().mockResolvedValue({ id: 1 }),
  }),
}));
vi.mock('../hooks/useAirdropMutations.web3.rpc', () => ({
  useAirdropMutationsWeb3Rpc: mocks.web3('createAirdrop'),
}));
vi.mock('../hooks/useAcceptInvestmentMutations.web3.rpc', () => ({
  useAcceptInvestmentMutationsWeb3Rpc: mocks.web3('createAcceptInvestment'),
}));
vi.mock('../hooks/useDeployFundsMutations.web3.rpc', () => ({
  useDeployFundsMutationsWeb3Rpc: mocks.web3('createDeployFunds'),
}));
vi.mock('../hooks/useExchangeStakesAndTokensMutations.web3.rpc', () => ({
  useExchangeStakesAndTokensMutationsWeb3Rpc: mocks.web3(
    'createExchangeStakesAndTokens',
  ),
}));
vi.mock('../hooks/usePayForExpensesMutations.web3.rpc', () => ({
  usePayForExpensesMutationsWeb3Rpc: mocks.web3('createPayForExpenses'),
}));
vi.mock('../hooks/useProposeAContributionMutations.web3.rsc', () => ({
  useProposeAContributionMutationsWeb3Rpc: mocks.web3(
    'createProposeAContribution',
  ),
}));
vi.mock('../hooks/useMintTokensToSpaceTreasuryMutations.web3.rsc', () => ({
  useMintTokensToSpaceTreasuryMutationsWeb3Rsc: mocks.web3(
    'mintTokensToSpaceTreasury',
  ),
}));
vi.mock('../hooks/useTokenBackingVaultMutations.web3.rsc', () => ({
  useTokenBackingVaultMutationsWeb3Rsc: mocks.web3(
    'createTokenBackingVaultProposal',
  ),
}));
vi.mock('../hooks/useTokenBurningMutations.web3.rsc', () => ({
  useTokenBurningMutationsWeb3Rsc: mocks.web3('createTokenBurning'),
}));
vi.mock('../hooks/useChangeVotingMethodMutations.web3.rsc', () => ({
  useChangeVotingMethodMutationsWeb3Rpc: mocks.web3('createChangeVotingMethod'),
}));
vi.mock('../hooks/useRedeemTokensMutations.web3.rpc', () => ({
  useRedeemTokensMutationsWeb3Rpc: mocks.web3('createRedeemTokens'),
}));
vi.mock('../hooks/useMembershipExitMutations.web.rpc', () => ({
  useMembershipExitWeb3Rpc: mocks.web3('membershipExit'),
}));
vi.mock('../hooks/useSpaceToSpaceMembershipMutations.web3.rsc', () => ({
  useSpaceToSpaceMembershipWeb3Rpc: mocks.web3('spaceToSpaceMembership'),
}));
vi.mock('../hooks/useSpaceTokenPurchaseMutations.web3.rsc', () => ({
  useSpaceTokenPurchaseMutationsWeb3Rpc: mocks.web3(
    'createSpaceTokenPurchaseProposal',
  ),
}));
vi.mock('../hooks/useActivateSpacesMutations.web3.rsc', () => ({
  useActivateSpacesMutationsWeb3Rpc: mocks.web3('activateInSpaces'),
}));
vi.mock('../hooks/useBuyHyphaTokensMutations.web3.rsc', () => ({
  useBuyHyphaTokensMutationsWeb3Rpc: mocks.web3('investInHypha'),
}));
vi.mock('../hooks/useIssueNewTokenMutations.web3.rsc', () => ({
  useIssueTokenMutationsWeb3Rpc: mocks.web3('createIssueToken'),
}));
vi.mock('../hooks/useUpdateIssuedTokenMutations.web3.rpc', () => ({
  useUpdateIssuedTokenMutationsWeb3Rpc: mocks.web3('updateIssuedToken'),
}));

import { useCreateAirdropOrchestrator } from '../hooks/useCreateAirdropOrchestrator';
import { useCreateAcceptInvestmentOrchestrator } from '../hooks/useCreateAcceptInvestmentOrchestrator';
import { useCreateDeployFundsOrchestrator } from '../hooks/useCreateDeployFundsOrchestrator';
import { useCreateExchangeStakesAndTokensOrchestrator } from '../hooks/useCreateExchangeStakesAndTokensOrchestrator';
import { useCreatePayForExpensesOrchestrator } from '../hooks/useCreatePayForExpensesOrchestrator';
import { useCreateProposeAContributionOrchestrator } from '../hooks/useCreateProposeAContributionOrchestrator';
import { useCreateMintTokensToSpaceTreasuryOrchestrator } from '../hooks/useMintTokensToSpaceTreasuryOrchestrator';
import { useCreateTokenBackingVaultOrchestrator } from '../hooks/useTokenBackingVaultOrchestrator';
import { useTokenBurningOrchestrator } from '../hooks/useTokenBurningOrchestrator';
import { useCreateChangeVotingMethodOrchestrator } from '../hooks/useChangeVotingMethodOrchestrator';
import { useCreateRedeemTokensOrchestrator } from '../hooks/useCreateRedeemTokensOrchestrator';
import { useMembershipExitOrchestrator } from '../hooks/useMembershipExitOrchestrator';
import { useSpaceToSpaceMembershipOrchestrator } from '../hooks/useSpaceToSpaceMembershipOrchestrator';
import { useSpaceTokenPurchaseOrchestrator } from '../hooks/useSpaceTokenPurchaseOrchestrator';
import { useActivateSpacesOrchestrator } from '../hooks/useActivateSpacesOrchestrator';
import { useBuyHyphaTokensOrchestrator } from '../hooks/useBuyHyphaTokensOrchestrator';
import { useCreateIssueTokenOrchestrator } from '../hooks/useIssueNewTokenOrchestrator';
import { useUpdateIssuedTokenOrchestrator } from '../hooks/useUpdateIssuedTokenOrchestrator';

const address = '0xAbCdEf0000000000000000000000000000000001';

/** One argument that carries what every flow reads before its first write. */
const baseArg = {
  title: 'Proposal',
  description: 'A proposal used by this test.',
  creatorId: 7,
  spaceId: 3,
  web3SpaceId: 11,
  space: address.toLowerCase(),
  member: address,
  spaces: [],
  airdrop: [],
  mint: { amount: 1, token: address },
  tokenBurning: { token: address, burns: [] },
  tokenBackingVault: { spaceToken: address },
  redemptions: [],
  conversions: [],
  payouts: [],
  payout: { amount: '1' },
  recipient: address,
  investorSendLegs: [{ amount: '1', token: address }],
  spaceReceiveLegs: [{ amount: '1', token: address }],
  redemption: { amount: '1', token: address, vaultWeb3SpaceId: 11 },
};

const flows = [
  {
    name: 'Airdrop',
    useFlow: useCreateAirdropOrchestrator,
    trigger: 'createAirdrop',
    idField: 'spaceId',
  },
  {
    name: 'AcceptInvestment',
    useFlow: useCreateAcceptInvestmentOrchestrator,
    trigger: 'createAcceptInvestment',
    idField: 'spaceId',
  },
  {
    name: 'DeployFunds',
    useFlow: useCreateDeployFundsOrchestrator,
    trigger: 'createDeployFunds',
    idField: 'spaceId',
  },
  {
    name: 'ExchangeStakesAndTokens',
    useFlow: useCreateExchangeStakesAndTokensOrchestrator,
    trigger: 'createExchangeStakesAndTokens',
    idField: 'spaceId',
  },
  {
    name: 'PayForExpenses',
    useFlow: useCreatePayForExpensesOrchestrator,
    trigger: 'createPayForExpenses',
    idField: 'spaceId',
  },
  {
    name: 'ProposeAContribution',
    useFlow: useCreateProposeAContributionOrchestrator,
    trigger: 'createProposeAContribution',
    idField: 'spaceId',
  },
  {
    name: 'MintTokensToSpaceTreasury',
    useFlow: useCreateMintTokensToSpaceTreasuryOrchestrator,
    trigger: 'createMintTokensToSpaceTreasury',
    idField: 'spaceId',
  },
  {
    name: 'TokenBackingVault',
    useFlow: useCreateTokenBackingVaultOrchestrator,
    trigger: 'createTokenBackingVault',
    idField: 'spaceId',
  },
  {
    name: 'TokenBurning',
    useFlow: useTokenBurningOrchestrator,
    trigger: 'createTokenBurning',
    idField: 'spaceId',
  },
  {
    name: 'ChangeVotingMethod',
    useFlow: useCreateChangeVotingMethodOrchestrator,
    trigger: 'createChangeVotingMethod',
    idField: 'spaceId',
  },
  {
    name: 'CreateRedeemTokens',
    useFlow: useCreateRedeemTokensOrchestrator,
    trigger: 'createRedeemTokens',
    idField: 'proposalWeb3SpaceId',
  },
  {
    name: 'MembershipExit',
    useFlow: useMembershipExitOrchestrator,
    trigger: 'membershipExitAction',
    idField: 'spaceId',
  },
  {
    name: 'SpaceToSpaceMembership',
    useFlow: useSpaceToSpaceMembershipOrchestrator,
    trigger: 'spaceToSpaceAction',
    idField: 'spaceId',
  },
  {
    name: 'SpaceTokenPurchase',
    useFlow: useSpaceTokenPurchaseOrchestrator,
    trigger: 'createSpaceTokenPurchase',
    idField: 'spaceId',
  },
  {
    name: 'ActivateSpaces',
    useFlow: useActivateSpacesOrchestrator,
    trigger: 'activateSpaces',
    idField: 'spaceId',
  },
  {
    name: 'BuyHyphaTokens',
    useFlow: useBuyHyphaTokensOrchestrator,
    trigger: 'buyHyphaTokens',
    idField: 'spaceId',
  },
  {
    name: 'IssueNewToken',
    useFlow: useCreateIssueTokenOrchestrator,
    trigger: 'createIssueToken',
    idField: 'spaceId',
  },
  {
    name: 'UpdateIssuedToken',
    useFlow: useUpdateIssuedTokenOrchestrator,
    trigger: 'updateIssuedToken',
    idField: null,
  },
];

const config = {};

async function run(
  flow: (typeof flows)[number],
  arg: Record<string, unknown>,
  withConfig: unknown = config,
) {
  const { result } = renderHook(() =>
    (flow.useFlow as (params: unknown) => Record<string, unknown>)({
      authToken: 'token',
      config: withConfig,
      spaces: [{ address, web3SpaceId: 22 }],
    }),
  );
  const trigger = result.current[flow.trigger] as (
    value: unknown,
  ) => Promise<unknown>;
  let error: unknown;
  await act(async () => {
    try {
      await trigger(arg);
    } catch (caught) {
      error = caught;
    }
  });
  return error;
}

beforeEach(() => {
  mocks.web2.createAgreement.mockReset();
  mocks.web2.createAgreement.mockResolvedValue({ id: 1, slug: 'proposal' });
  mocks.web2.deleteAgreementBySlug.mockReset();
  mocks.web3Send.mockReset();
  mocks.web3Send.mockResolvedValue('0xabc');
});

describe.each(flows)('$name proposal', (flow) => {
  it.each([undefined, null, 0])(
    'saves nothing when the on-chain space id is %s',
    async (web3SpaceId) => {
      const error = await run(flow, { ...baseArg, web3SpaceId });

      expect(error).toBeInstanceOf(SpaceNotOnChainError);
      expect(mocks.web2.createAgreement).not.toHaveBeenCalled();
      expect(mocks.web3Send).not.toHaveBeenCalled();
    },
  );

  it('saves nothing without a wallet config', async () => {
    const error = await run(flow, baseArg, null);

    expect(error).toBeInstanceOf(Error);
    expect(mocks.web2.createAgreement).not.toHaveBeenCalled();
  });
});

describe.each(flows.filter((flow) => flow.idField))(
  '$name proposal with an on-chain space id',
  (flow) => {
    it('saves the agreement and sends that id on chain', async () => {
      const error = await run(flow, baseArg);

      expect(error).toBeUndefined();
      expect(mocks.web2.createAgreement).toHaveBeenCalledTimes(1);
      expect(mocks.web2.deleteAgreementBySlug).not.toHaveBeenCalled();
      expect(mocks.web3Send).toHaveBeenCalledWith(
        expect.objectContaining({ [flow.idField as string]: 11 }),
      );
    });
  },
);

describe('space to space membership target', () => {
  const flow = flows.find(({ name }) => name === 'SpaceToSpaceMembership')!;

  it('matches the target address regardless of case', async () => {
    await run(flow, { ...baseArg, space: address.toUpperCase() });

    expect(mocks.web3Send).toHaveBeenCalledWith(
      expect.objectContaining({ space: 22, spaceId: 11 }),
    );
  });

  it('saves nothing when no space matches the target address', async () => {
    const error = await run(flow, { ...baseArg, space: '0x0' });

    expect(error).toBeInstanceOf(SpaceNotOnChainError);
    expect(mocks.web2.createAgreement).not.toHaveBeenCalled();
  });
});

describe('space token purchase', () => {
  const flow = flows.find(({ name }) => name === 'SpaceTokenPurchase')!;

  it('does not send the database space id on chain', async () => {
    await run(flow, { ...baseArg, web3SpaceId: undefined });

    expect(mocks.web3Send).not.toHaveBeenCalled();
  });
});
