// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { useFormContext, type UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProposalDraftRecord } from '@hypha-platform/core/client';

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({}),
  usePathname: () => '',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('wagmi', () => ({ useConfig: () => ({}) }));
vi.mock('swr', () => ({ mutate: vi.fn(), default: vi.fn() }));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    user: { id: 'u1' },
    isLoading: false,
    getAccessToken: async () => 'token',
  }),
}));
vi.mock('@hypha-platform/ui', () => ({
  Button: () => null,
  Separator: () => null,
  Form: ({ children }: { children?: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@hypha-platform/core/client', async (original) => ({
  ...(await original<typeof import('@hypha-platform/core/client')>()),
  useMe: () => ({ person: { id: 9, name: 'Ada', surname: 'L' } }),
  useJwt: () => ({ jwt: 'jwt' }),
  useUpdateIssuedTokenOrchestrator: () => ({
    updateIssuedToken: vi.fn(),
    reset: vi.fn(),
    currentAction: '',
    isError: false,
    isPending: false,
    progress: 0,
    agreement: undefined,
  }),
}));
vi.mock('../../../spaces/components/space-loading-backdrop', () => ({
  SpaceLoadingBackdrop: ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('../../../agreements', () => ({
  CreateAgreementBaseFields: () => null,
}));
vi.mock('../../../hooks', () => ({
  useDbTokens: () => ({ tokens: [], refetchDbTokens: vi.fn() }),
  useScrollToErrors: () => undefined,
  useResubmitProposalData: () => ({ resubmitKey: 0 }),
  useSyncProposalFormIds: () => undefined,
}));
vi.mock('../../../proposal-drafts/requests', () => ({
  saveProposalDraftRequest: mocks.save,
  deleteProposalDraftRequest: mocks.remove,
  getProposalDraftRequest: vi.fn(),
  listProposalDraftsRequest: vi.fn(),
}));

import { PROPOSAL_DRAFT_AUTOSAVE_MS } from '../../../proposal-drafts/autosave';
import {
  ProposalDraftContext,
  type ProposalDraftContextValue,
} from '../../../proposal-drafts/proposal-draft-gate';
import { UpdateIssuedTokenForm } from '../update-issued-token-form';

type Values = Record<string, unknown>;

const ADDRESS = '0x' + '1'.repeat(40);
const ICON = 'https://files.example/qat.png';
const MINTER = '0x' + 'c'.repeat(40);

let form!: UseFormReturn<Values>;

/** Stands in for the plugin: the test plays what it does to the form. */
function Plugin() {
  form = useFormContext<Values>();
  return null;
}

function tree(resumed: ProposalDraftRecord | null = null) {
  const value: ProposalDraftContextValue = {
    spaceSlug: 'vault-test',
    resumed,
    adopt: () => undefined,
  };
  return (
    <ProposalDraftContext.Provider value={value}>
      <UpdateIssuedTokenForm
        spaceId={5}
        web3SpaceId={7}
        successfulUrl="/done"
        plugin={<Plugin />}
      />
    </ProposalDraftContext.Provider>
  );
}

/** What the plugin writes when the token is picked: the token as it is, not a change. */
function tokenIsRead() {
  const read = (name: string, value: unknown) =>
    form.setValue(name, value, { shouldDirty: false });
  form.setValue('tokenAddress', ADDRESS, { shouldDirty: true });
  read('name', 'Qatest Token');
  read('symbol', 'QAT');
  read('type', 'utility');
  read('iconUrl', ICON);
  read('initialIconUrl', ICON);
  read('capital', 'financial');
  read('maxSupply', 500);
  read('enableLimitedSupply', true);
  read('transferable', true);
  read('enableProposalAutoMinting', false);
  read('creditBaselineDefaultLimit', 10);
  read('whitelistBaselineFrom', ['0x' + 'd'.repeat(40)]);
}

/** A setting the person changes in the form. */
const change = (name: string, value: unknown) =>
  form.setValue(name, value, { shouldDirty: true });

/** What the browser reports when the person presses a key: heard by the draft hook. */
function personTypes() {
  const call = vi
    .mocked(window.addEventListener)
    .mock.calls.filter(([name]) => name === 'keydown')
    .at(-1);
  if (!call) throw new Error('the form does not listen for input');
  (call[1] as (event: Event) => void)({ isTrusted: true } as Event);
}

const wait = (ms = PROPOSAL_DRAFT_AUTOSAVE_MS) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const lastSaved = (): Values => mocks.save.mock.calls.at(-1)![0].payload;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(window, 'addEventListener');
  mocks.save.mockResolvedValue({
    ok: true,
    id: 10,
    updatedAt: '2026-12-30T10:00:00.000Z',
  });
  mocks.remove.mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('UpdateIssuedTokenForm, as a draft', () => {
  it('keeps the settings the person changed, not the token as it was read', async () => {
    render(tree());
    act(() => tokenIsRead());
    personTypes();
    act(() => {
      change('title', 'Update the QA token');
      change('name', 'Qatest Token Two');
      change('maxSupply', 1000);
      change('enableTokenPrice', true);
      change('tokenPrice', 2);
      change('referenceCurrency', 'EUR');
      change('authorizedMinters', [MINTER]);
    });
    await wait();

    const saved = lastSaved();
    expect(saved).toMatchObject({
      title: 'Update the QA token',
      tokenAddress: ADDRESS,
      name: 'Qatest Token Two',
      maxSupply: 1000,
      enableTokenPrice: true,
      tokenPrice: 2,
      referenceCurrency: 'EUR',
      authorizedMinters: [MINTER],
    });
    // Read from the token, unchanged: read again when the draft is opened.
    for (const name of [
      'symbol',
      'type',
      'iconUrl',
      'initialIconUrl',
      'capital',
      'enableLimitedSupply',
      'transferable',
      'enableProposalAutoMinting',
      'creditBaselineDefaultLimit',
      'whitelistBaselineFrom',
    ]) {
      expect(saved).not.toHaveProperty(name);
    }
  });

  it('a change the person takes back is no longer in the draft', async () => {
    render(tree());
    act(() => tokenIsRead());
    personTypes();
    act(() => change('enableTokenPrice', true));
    await wait();
    expect(lastSaved()).toMatchObject({ enableTokenPrice: true });

    act(() => change('enableTokenPrice', false));
    await wait();
    expect(lastSaved()).not.toHaveProperty('enableTokenPrice');
  });

  it('an icon is kept when it is another uploaded address, not when it is the token own', async () => {
    render(tree());
    act(() => tokenIsRead());
    personTypes();
    // The form can mark the icon as changed while it is still the token's own.
    act(() => {
      change('title', 'Update the QA token');
      change('iconUrl', ICON);
    });
    await wait();
    expect(lastSaved()).not.toHaveProperty('iconUrl');

    act(() => change('iconUrl', 'https://files.example/new.png'));
    await wait();
    expect(lastSaved()).toMatchObject({
      iconUrl: 'https://files.example/new.png',
    });

    // A picked file is not uploaded yet: a draft cannot keep it.
    act(() => change('iconUrl', new File(['x'], 'icon.png')));
    await wait();
    expect(lastSaved()).not.toHaveProperty('iconUrl');
  });

  it('a resumed draft settings are not starting values: the plugin puts them back as changes', () => {
    render(
      tree({
        id: 10,
        spaceId: 5,
        spaceSlug: 'vault-test',
        spaceTitle: 'Vault Test',
        proposalType: 'update-issued-token',
        title: 'Update the QA token',
        createdAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
        payload: {
          title: 'Update the QA token',
          description: 'Why',
          tokenAddress: ADDRESS,
          name: 'Qatest Token Two',
          maxSupply: 1000,
          authorizedMinters: [MINTER],
          initialIconUrl: 'https://files.example/old.png',
        },
      } as ProposalDraftRecord),
    );

    expect(form.getValues()).toMatchObject({
      title: 'Update the QA token',
      description: 'Why',
      tokenAddress: ADDRESS,
      authorizedMinters: [MINTER],
      // Held back.
      name: '',
      maxSupply: 0,
      initialIconUrl: '',
    });
  });
});
