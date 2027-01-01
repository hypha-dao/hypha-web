// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProposalDraftRecord } from '@hypha-platform/core/client';
import type { ProposalDraftLoad } from '../requests';

const nav = vi.hoisted(() => ({
  pathname: '/en/dho/vault-test/agreements/create/deploy-funds',
  search: '',
}));
const auth = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  isLoading: false,
}));
const mocks = vi.hoisted(() => ({
  getProposalDraftRequest: vi.fn(),
  clearResubmit: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
  useParams: () => ({ id: 'vault-test' }),
}));
vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    user: auth.user,
    isLoading: auth.isLoading,
    getAccessToken: async () => 'token',
  }),
}));
vi.mock('../requests', () => ({
  getProposalDraftRequest: mocks.getProposalDraftRequest,
}));
vi.mock('../../hooks/use-resubmit-proposal-data', () => ({
  clearResubmitProposalSessionStorage: mocks.clearResubmit,
}));

import {
  ProposalDraftContext,
  ProposalDraftGate,
} from '../proposal-draft-gate';
import { resumedProposalDraftPayload } from '../resumed-draft';

const FUNDS = '/en/dho/vault-test/agreements/create/deploy-funds';
const AIRDROP = '/en/dho/vault-test/agreements/create/airdrop';

const draft = (over: Partial<ProposalDraftRecord> = {}): ProposalDraftRecord =>
  ({
    id: 5,
    spaceId: 3,
    spaceSlug: 'vault-test',
    spaceTitle: 'Vault Test',
    proposalType: 'deploy-funds',
    title: 'Fund the garden',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    payload: { title: 'Fund the garden' },
    ...over,
  } as ProposalDraftRecord);

const found = (record = draft()): ProposalDraftLoad => ({
  status: 'found',
  draft: record,
});

let mounts = 0;
let adopt: ((id: number) => void) | undefined;

/** Stands in for a create form: shows what it was opened on, and counts how often it mounts. */
function Form() {
  const context = React.useContext(ProposalDraftContext);
  adopt = context?.adopt;
  React.useEffect(() => {
    mounts += 1;
  }, []);
  return (
    <div data-testid="form">
      {context?.resumed
        ? `draft ${context.resumed.id}: ${String(
            context.resumed.payload.title,
          )}`
        : 'empty'}
    </div>
  );
}

const tree = () => (
  <ProposalDraftGate>
    <Form />
  </ProposalDraftGate>
);

/** Lets the pending request answer and React settle. */
const settle = () => act(async () => undefined);

function go(pathname: string, search = '') {
  nav.pathname = pathname;
  nav.search = search;
  window.history.replaceState(null, '', `${pathname}${search}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  mounts = 0;
  adopt = undefined;
  auth.user = { id: 'u1' };
  auth.isLoading = false;
  go(FUNDS);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ProposalDraftGate', () => {
  it('renders the form at once when the address names no draft', () => {
    render(tree());
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(mocks.getProposalDraftRequest).not.toHaveBeenCalled();
  });

  it('loads the draft before the form renders, so the form starts from it', async () => {
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest.mockResolvedValue(found());
    render(tree());
    expect(screen.queryByTestId('form')).toBeNull();
    await settle();
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );
    expect(mounts).toBe(1);
    expect(mocks.getProposalDraftRequest).toHaveBeenCalledWith(
      expect.objectContaining({ spaceSlug: 'vault-test', draftId: 5 }),
    );
    // Resubmit data left over from earlier must not replace the draft.
    expect(mocks.clearResubmit).toHaveBeenCalledTimes(1);
    expect(resumedProposalDraftPayload('deploy-funds')).toEqual({
      title: 'Fund the garden',
    });
  });

  it('a draft that is not this person’s opens the empty form and drops the id', async () => {
    go(FUNDS, '?draft=99');
    mocks.getProposalDraftRequest.mockResolvedValue({ status: 'missing' });
    render(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(window.location.search).toBe('');
    expect(mocks.clearResubmit).not.toHaveBeenCalled();
  });

  it('asks again when the draft could not be loaded, and keeps the id if it never can', async () => {
    vi.useFakeTimers();
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest
      .mockResolvedValueOnce({ status: 'unavailable' })
      .mockResolvedValueOnce(found());
    render(tree());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(mocks.getProposalDraftRequest).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );
    cleanup();

    mocks.getProposalDraftRequest.mockReset();
    mocks.getProposalDraftRequest.mockResolvedValue({ status: 'unavailable' });
    go(FUNDS, '?draft=5');
    render(tree());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(mocks.getProposalDraftRequest).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(window.location.search).toBe('?draft=5');
  });

  it('someone not signed in gets the empty form with the id kept, and the draft once they sign in', async () => {
    auth.user = null;
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest.mockResolvedValue(found());
    const view = render(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(mocks.getProposalDraftRequest).not.toHaveBeenCalled();
    expect(window.location.search).toBe('?draft=5');

    auth.user = { id: 'u1' };
    view.rerender(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );
  });

  it('waits for sign-in to settle before it decides anything', async () => {
    auth.user = null;
    auth.isLoading = true;
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest.mockResolvedValue(found());
    const view = render(tree());
    await settle();
    expect(screen.queryByTestId('form')).toBeNull();
    expect(mocks.getProposalDraftRequest).not.toHaveBeenCalled();

    auth.user = { id: 'u1' };
    auth.isLoading = false;
    view.rerender(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );
  });

  it('a draft the open form made itself is not loaded and does not remount the form', async () => {
    const view = render(tree());
    expect(mounts).toBe(1);
    // The form saved itself as draft 8 and put that in the address.
    act(() => adopt!(8));
    go(FUNDS, '?draft=8');
    view.rerender(tree());
    await settle();
    expect(mocks.getProposalDraftRequest).not.toHaveBeenCalled();
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(mounts).toBe(1);
  });

  it('the form stays on its draft when the address drops the id (the proposal was published)', async () => {
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest.mockResolvedValue(found());
    const view = render(tree());
    await settle();
    go(FUNDS);
    view.rerender(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );
    expect(mounts).toBe(1);
  });

  it('coming back to a form loads its draft anew, never the copy from the earlier visit', async () => {
    go(FUNDS, '?draft=5');
    mocks.getProposalDraftRequest.mockResolvedValue(found());
    const view = render(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the garden',
    );

    // On to another create form in the same layout: it must not get this draft.
    go(AIRDROP);
    view.rerender(tree());
    await settle();
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(resumedProposalDraftPayload('deploy-funds')).toBeNull();

    // Back. Meanwhile the draft was saved with a new title.
    mocks.getProposalDraftRequest.mockResolvedValue(
      found(draft({ payload: { title: 'Fund the orchard' } })),
    );
    go(FUNDS, '?draft=5');
    view.rerender(tree());
    expect(screen.queryByTestId('form')).toBeNull();
    await settle();
    expect(mocks.getProposalDraftRequest).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 5: Fund the orchard',
    );
  });

  it('coming back to a form that made its own draft loads that draft', async () => {
    const view = render(tree());
    act(() => adopt!(8));
    go(FUNDS, '?draft=8');
    view.rerender(tree());
    await settle();
    expect(mocks.getProposalDraftRequest).not.toHaveBeenCalled();

    go(AIRDROP);
    view.rerender(tree());
    await settle();

    mocks.getProposalDraftRequest.mockResolvedValue(
      found(draft({ id: 8, payload: { title: 'Typed before' } })),
    );
    go(FUNDS, '?draft=8');
    view.rerender(tree());
    await settle();
    expect(mocks.getProposalDraftRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('form').textContent).toBe(
      'draft 8: Typed before',
    );
  });

  it('an answer that arrives after the person moved on is dropped', async () => {
    go(FUNDS, '?draft=5');
    let answer!: (value: ProposalDraftLoad) => void;
    mocks.getProposalDraftRequest.mockReturnValue(
      new Promise<ProposalDraftLoad>((resolve) => {
        answer = resolve;
      }),
    );
    const view = render(tree());
    go(AIRDROP);
    view.rerender(tree());
    await act(async () => answer(found()));
    expect(screen.getByTestId('form').textContent).toBe('empty');
    expect(resumedProposalDraftPayload('deploy-funds')).toBeNull();
  });
});
