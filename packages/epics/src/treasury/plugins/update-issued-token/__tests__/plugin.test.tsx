// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProposalDraftRecord } from '@hypha-platform/core/client';

type DbToken = Record<string, unknown>;
type OnChain = Record<string, unknown>;

// What the token is, as the plugin reads it: the stored row, the chain, the whitelists.
const token = vi.hoisted(() => ({
  db: [] as Record<string, unknown>[],
  onChain: undefined as Record<string, unknown> | undefined,
  baseline: {
    from: [] as string[],
    to: [] as string[],
    transferMemberAddresses: [] as string[],
    receiveMemberAddresses: [] as string[],
    transferSpaceIds: [] as number[],
    receiveSpaceIds: [] as number[],
  },
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('next/navigation', () => ({
  useParams: () => ({ lang: 'en' }),
  usePathname: () => '',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('swr', () => ({ mutate: vi.fn(), default: vi.fn() }));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    user: { id: 'u1' },
    isLoading: false,
    getAccessToken: async () => 'token',
  }),
}));
vi.mock('@hypha-platform/ui', () => ({
  FormControl: () => null,
  FormField: () => null,
  FormItem: () => null,
  FormLabel: () => null,
  Separator: () => null,
  Skeleton: () => null,
  Switch: () => null,
}));
vi.mock('@hypha-platform/core/client', async (original) => ({
  ...(await original<typeof import('@hypha-platform/core/client')>()),
  useJwt: () => ({ jwt: 'jwt' }),
  useTokenOnChainData: () => ({ data: token.onChain, isLoading: false }),
  useTokenUpdateForSpaceTokenAddress: () => ({ tokenUpdate: undefined }),
  fetchWhitelistBaselineFromChain: async () => token.baseline,
}));
vi.mock('../../../../hooks', () => ({
  useDbTokens: () => ({
    tokens: token.db,
    isLoading: false,
    refetchDbTokens: vi.fn(),
  }),
}));
vi.mock('../../../hooks', () => ({
  useTokenSupply: () => ({ supply: 0, isLoading: false }),
}));
// The sections themselves are stood in for: what is under test is what the plugin does to
// the form's values and when it shows them.
vi.mock('../../../components', () => ({
  GeneralTokenSettings: () => null,
  AdvancedSettingsToggle: ({
    showAdvancedSettings,
  }: {
    showAdvancedSettings: boolean;
  }) => (
    <div data-testid="advanced-toggle" data-on={String(showAdvancedSettings)} />
  ),
  AdvancedTokenSettings: () => <div data-testid="advanced-settings" />,
  DecaySettingsToggle: ({
    showDecaySettings,
  }: {
    showDecaySettings: boolean;
  }) => <div data-testid="decay-toggle" data-on={String(showDecaySettings)} />,
  DecaySettingsField: () => <div data-testid="decay-fields" />,
  SelectTokenField: () => null,
}));

import {
  ProposalDraftContext,
  type ProposalDraftContextValue,
} from '../../../../proposal-drafts/proposal-draft-gate';
import { useProposalDraftDefaults } from '../../../../proposal-drafts/use-proposal-draft';
import {
  UPDATE_TOKEN_DRAFT_HELD_BACK,
  UPDATE_TOKEN_SETTING_FIELDS,
} from '../../../utils/update-token-draft';
import { UpdateIssuedTokenPlugin } from '../plugin';

type Values = Record<string, unknown>;

/** The form's own defaults, as `UpdateIssuedTokenForm` sets them. */
const FORM_DEFAULTS: Values = {
  title: '',
  description: '',
  name: '',
  symbol: '',
  iconUrl: '',
  initialIconUrl: '',
  type: undefined,
  capital: '',
  maxSupply: 0,
  decaySettings: { decayInterval: 2592000, decayPercentage: 1 },
  isVotingToken: false,
  transferable: true,
  enableAdvancedTransferControls: false,
  transferWhitelist: undefined,
  enableProposalAutoMinting: true,
  enableLimitedSupply: false,
  maxSupplyType: undefined,
  enableTokenPrice: false,
  referenceCurrency: undefined,
  tokenPrice: undefined,
  tokenAddress: undefined,
  archiveToken: false,
  enableMutualCredit: false,
  defaultCreditLimit: undefined,
  creditWhitelistedSpaceIds: [],
  creditBaselineDefaultLimit: undefined,
  creditBaselineWhitelistedSpaceIds: undefined,
  authorizedMinters: [],
  authorizedMintersToRevoke: [],
};

const ADDRESS = '0x' + '1'.repeat(40);
const OTHER_ADDRESS = '0x' + '2'.repeat(40);
const ICON = 'https://files.example/qat.png';
const MINTER = '0x' + 'c'.repeat(40);

const dbToken = (over: DbToken = {}): DbToken => ({
  id: 1,
  spaceId: 5,
  address: ADDRESS,
  name: 'Qatest Token',
  symbol: 'QAT',
  type: 'utility',
  iconUrl: ICON,
  maxSupply: 0,
  transferable: true,
  isVotingToken: false,
  decayInterval: 0,
  decayPercentage: 0,
  archived: false,
  referenceCurrency: undefined,
  referencePrice: undefined,
  capital: 'financial',
  ...over,
});

/** A plain token on chain: unlimited, auto-minting, transferable, no credit, no whitelists. */
const onChain = (over: OnChain = {}): OnChain => ({
  name: 'Qatest Token',
  symbol: 'QAT',
  maxSupply: 0,
  fixedMaxSupply: false,
  transferable: true,
  autoMinting: true,
  useTransferWhitelist: false,
  useReceiveWhitelist: false,
  archiveToken: false,
  defaultCreditLimit: 0,
  creditWhitelistedSpaceIds: [],
  ...over,
});

/** The changes QA made in the form: every advanced setting, and a new name. */
const CHANGES: Values = {
  name: 'Qatest Token Two',
  enableLimitedSupply: true,
  maxSupply: 1000,
  maxSupplyType: { label: 'Updatable Over Time', value: 'updatable' },
  enableProposalAutoMinting: false,
  enableAdvancedTransferControls: true,
  transferWhitelist: {
    from: [{ type: 'member', address: '0x' + 'a'.repeat(40) }],
    to: [{ type: 'space', address: '0x' + 'b'.repeat(40) }],
  },
  enableTokenPrice: true,
  referenceCurrency: 'EUR',
  tokenPrice: 2,
  enableMutualCredit: true,
  defaultCreditLimit: 50,
  creditWhitelistedSpaceIds: [12],
};

const draft = (payload: Values): ProposalDraftRecord =>
  ({
    id: 10,
    spaceId: 5,
    spaceSlug: 'vault-test',
    spaceTitle: 'Vault Test',
    proposalType: 'update-issued-token',
    title: 'Update the QA token',
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-30T00:00:00.000Z',
    payload,
  } as ProposalDraftRecord);

let form!: UseFormReturn<Values>;

function Form() {
  form = useForm<Values>({
    defaultValues: useProposalDraftDefaults(
      'update-issued-token',
      FORM_DEFAULTS,
      UPDATE_TOKEN_DRAFT_HELD_BACK,
    ),
  });
  // As the real form: it reads what changed when it publishes.
  void form.formState.dirtyFields;
  return (
    <FormProvider {...form}>
      <UpdateIssuedTokenPlugin spaceId={5} currentSpaceWeb3Id={7} />
    </FormProvider>
  );
}

function tree(resumed: ProposalDraftRecord | null) {
  const value: ProposalDraftContextValue = {
    spaceSlug: 'vault-test',
    resumed,
    adopt: () => undefined,
  };
  return (
    <ProposalDraftContext.Provider value={value}>
      <Form />
    </ProposalDraftContext.Provider>
  );
}

/** Lets what the plugin is waiting for (the whitelists read from chain) arrive. */
const settle = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

async function open(resumed: ProposalDraftRecord | null) {
  const view = render(tree(resumed));
  await settle();
  return view;
}

/** The token's stored row or its chain state arrives, as it does after the form is open. */
async function arrive(
  view: ReturnType<typeof render>,
  resumed: ProposalDraftRecord | null,
  what: { db?: DbToken[]; onChain?: OnChain },
) {
  if (what.db) token.db = what.db;
  if (what.onChain) token.onChain = what.onChain;
  view.rerender(tree(resumed));
  await settle();
}

/** The settings the form marks as changed: what publishing sends. */
const changedSettings = () =>
  UPDATE_TOKEN_SETTING_FIELDS.filter((name) => {
    const dirty = (form.formState.dirtyFields as Values)[name];
    return (
      dirty === true ||
      (typeof dirty === 'object' &&
        dirty !== null &&
        Object.keys(dirty).length > 0)
    );
  }).sort();

const valuesOf = (names: string[]) =>
  Object.fromEntries(names.map((name) => [name, form.getValues(name)]));

beforeEach(() => {
  token.db = [];
  token.onChain = undefined;
  token.baseline = {
    from: [],
    to: [],
    transferMemberAddresses: [],
    receiveMemberAddresses: [],
    transferSpaceIds: [],
    receiveSpaceIds: [],
  };
});

afterEach(cleanup);

describe('UpdateIssuedTokenPlugin, on a resumed draft', () => {
  const payload = {
    title: 'Update the QA token',
    tokenAddress: ADDRESS,
    ...CHANGES,
    authorizedMinters: [MINTER],
  };

  it('puts every changed setting back over the token as it is now, and marks it as changed', async () => {
    token.db = [dbToken()];
    token.onChain = onChain();
    await open(draft(payload));

    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);
    expect(form.getValues('authorizedMinters')).toEqual([MINTER]);
    // What the person left alone is the token's own.
    expect(form.getValues('symbol')).toBe('QAT');
    expect(form.getValues('iconUrl')).toBe(ICON);
    expect(form.getValues('type')).toBe('utility');
    expect(form.getValues('transferable')).toBe(true);
    // Publishing sends what is marked: the changes, and nothing the person did not change.
    expect(changedSettings()).toEqual(Object.keys(CHANGES).sort());
    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('true');
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('keeps them where React mounts everything twice (strict mode)', async () => {
    token.db = [dbToken()];
    token.onChain = onChain();
    render(<React.StrictMode>{tree(draft(payload))}</React.StrictMode>);
    await settle();

    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);
    expect(form.getValues('authorizedMinters')).toEqual([MINTER]);
    expect(changedSettings()).toEqual(Object.keys(CHANGES).sort());
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('keeps them when the token is read only after the form is open', async () => {
    const resumed = draft(payload);
    const view = await open(resumed);
    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);

    await arrive(view, resumed, { db: [dbToken()] });
    await arrive(view, resumed, { onChain: onChain() });

    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);
    expect(form.getValues('authorizedMinters')).toEqual([MINTER]);
    expect(form.getValues('symbol')).toBe('QAT');
    expect(changedSettings()).toEqual(Object.keys(CHANGES).sort());
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('keeps them when the chain answers before the stored token does', async () => {
    const resumed = draft(payload);
    // A token with credit on chain opens the advanced section by itself, while the token's
    // icon (from its stored row) is still missing.
    const view = await open(resumed);
    await arrive(view, resumed, {
      onChain: onChain({
        defaultCreditLimit: 10,
        creditWhitelistedSpaceIds: [7],
      }),
    });
    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);

    await arrive(view, resumed, { db: [dbToken()] });

    expect(valuesOf(Object.keys(CHANGES))).toEqual(CHANGES);
    expect(form.getValues('authorizedMinters')).toEqual([MINTER]);
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
    // What publishing compares the credit change with is still read from chain.
    expect(form.getValues('creditBaselineDefaultLimit')).toBe(10);
    expect(form.getValues('creditBaselineWhitelistedSpaceIds')).toEqual([7]);
  });

  it('the token as it is now shows where the draft holds no change', async () => {
    token.db = [dbToken({ maxSupply: 500 })];
    token.onChain = onChain({ maxSupply: 500, autoMinting: false });
    await open(draft({ tokenAddress: ADDRESS, name: 'Renamed' }));

    expect(form.getValues('name')).toBe('Renamed');
    expect(form.getValues('symbol')).toBe('QAT');
    expect(form.getValues('enableLimitedSupply')).toBe(true);
    expect(form.getValues('maxSupply')).toBe(500);
    expect(form.getValues('enableProposalAutoMinting')).toBe(false);
    expect(changedSettings()).toEqual(['name']);
    // Nothing under Advanced Token Settings was changed.
    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('false');
  });

  it('a whitelist the person changed is not replaced by the one on chain', async () => {
    token.db = [dbToken()];
    token.onChain = onChain({ useTransferWhitelist: true });
    token.baseline = {
      ...token.baseline,
      from: ['0x' + 'd'.repeat(40)],
      transferMemberAddresses: ['0x' + 'd'.repeat(40)],
    };
    await open(
      draft({
        tokenAddress: ADDRESS,
        transferWhitelist: CHANGES.transferWhitelist,
      }),
    );

    expect(form.getValues('transferWhitelist')).toEqual(
      CHANGES.transferWhitelist,
    );
    // The whitelist as it is on chain is still what publishing compares with.
    expect(form.getValues('whitelistBaselineFrom')).toEqual([
      '0x' + 'd'.repeat(40),
    ]);
    expect(form.getValues('enableAdvancedTransferControls')).toBe(true);
    expect(changedSettings()).toEqual(['transferWhitelist']);
  });

  it('an icon that is an uploaded address is kept, and compared with the token own icon', async () => {
    const newIcon = 'https://files.example/new.png';
    token.db = [dbToken()];
    token.onChain = onChain();
    await open(draft({ tokenAddress: ADDRESS, iconUrl: newIcon }));

    expect(form.getValues('iconUrl')).toBe(newIcon);
    expect(form.getValues('initialIconUrl')).toBe(ICON);
    expect(changedSettings()).toEqual(['iconUrl']);
  });

  it('an icon file the draft could not keep falls back to the token own icon', async () => {
    token.db = [dbToken()];
    token.onChain = onChain();
    // A picked file is not stored: the draft has no icon at all.
    await open(draft({ tokenAddress: ADDRESS, name: 'Renamed' }));

    expect(form.getValues('iconUrl')).toBe(ICON);
    expect(form.getValues('initialIconUrl')).toBe(ICON);
  });

  it('a voice token whose decay was changed opens with the decay settings shown', async () => {
    const decaySettings = { decayInterval: 604800, decayPercentage: 5 };
    token.db = [dbToken({ type: 'voice', transferable: false })];
    token.onChain = onChain({ transferable: false });
    await open(draft({ tokenAddress: ADDRESS, decaySettings }));

    expect(form.getValues('decaySettings')).toEqual(decaySettings);
    expect(screen.getByTestId('decay-toggle').dataset.on).toBe('true');
    expect(screen.getByTestId('decay-fields')).toBeTruthy();
  });

  it('minters alone open the advanced section', async () => {
    token.db = [dbToken()];
    token.onChain = onChain();
    await open(draft({ tokenAddress: ADDRESS, authorizedMinters: [MINTER] }));

    expect(form.getValues('authorizedMinters')).toEqual([MINTER]);
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('picking another token drops the changes: they were made to the first one', async () => {
    const other = dbToken({
      id: 2,
      address: OTHER_ADDRESS,
      name: 'Other Token',
      symbol: 'OTH',
    });
    token.db = [dbToken(), other];
    token.onChain = onChain();
    const resumed = draft(payload);
    const view = await open(resumed);

    act(() => form.setValue('tokenAddress', OTHER_ADDRESS));
    await arrive(view, resumed, {
      onChain: onChain({ name: 'Other Token', symbol: 'OTH' }),
    });

    expect(form.getValues('name')).toBe('Other Token');
    expect(form.getValues('symbol')).toBe('OTH');
    expect(form.getValues('enableLimitedSupply')).toBe(false);
    expect(form.getValues('enableTokenPrice')).toBe(false);
    expect(form.getValues('enableMutualCredit')).toBe(false);
    expect(form.getValues('authorizedMinters')).toEqual([]);
    expect(changedSettings()).toEqual([]);
  });

  it('what the form reads from the token is never taken from a draft', async () => {
    token.db = [dbToken()];
    token.onChain = onChain({ defaultCreditLimit: 10 });
    await open(
      draft({
        tokenAddress: ADDRESS,
        type: 'voice',
        isVotingToken: true,
        initialIconUrl: 'https://files.example/old.png',
        creditBaselineDefaultLimit: 999,
        whitelistBaselineFrom: ['0x' + 'e'.repeat(40)],
      }),
    );

    expect(form.getValues('type')).toBe('utility');
    expect(form.getValues('isVotingToken')).toBe(false);
    expect(form.getValues('initialIconUrl')).toBe(ICON);
    expect(form.getValues('creditBaselineDefaultLimit')).toBe(10);
    expect(form.getValues('whitelistBaselineFrom')).toEqual([]);
  });
});

describe('UpdateIssuedTokenPlugin, without a draft', () => {
  it('shows the picked token as it is, with nothing marked as changed', async () => {
    token.db = [dbToken({ maxSupply: 500 })];
    token.onChain = onChain({ maxSupply: 500, autoMinting: false });
    await open(null);

    act(() => form.setValue('tokenAddress', ADDRESS));
    await settle();

    expect(form.getValues('name')).toBe('Qatest Token');
    expect(form.getValues('symbol')).toBe('QAT');
    expect(form.getValues('iconUrl')).toBe(ICON);
    expect(form.getValues('enableLimitedSupply')).toBe(true);
    expect(form.getValues('maxSupply')).toBe(500);
    expect(form.getValues('enableProposalAutoMinting')).toBe(false);
    expect(changedSettings()).toEqual([]);
  });
});
