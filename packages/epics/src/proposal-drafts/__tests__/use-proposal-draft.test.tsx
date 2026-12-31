// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProposalDraftRecord } from '@hypha-platform/core/client';

const auth = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
}));
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  remove: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({
    user: auth.user,
    isLoading: false,
    getAccessToken: async () => 'token',
  }),
}));
vi.mock('swr', () => ({ mutate: mocks.mutate, default: vi.fn() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));
vi.mock('../../hooks/use-resubmit-proposal-data', () => ({
  clearResubmitProposalSessionStorage: vi.fn(),
}));
vi.mock('../requests', () => ({
  saveProposalDraftRequest: mocks.save,
  deleteProposalDraftRequest: mocks.remove,
  getProposalDraftRequest: vi.fn(),
  listProposalDraftsRequest: vi.fn(),
}));

import { PROPOSAL_DRAFT_AUTOSAVE_MS } from '../autosave';
import {
  ProposalDraftContext,
  type ProposalDraftContextValue,
} from '../proposal-draft-gate';
import {
  setProposalDraftSaveStatus,
  useProposalDraftSaveStatus,
} from '../save-status';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../use-proposal-draft';

type Values = { title: string; description: string; when?: Date };

const PATH = '/en/dho/vault-test/agreements/create/deploy-funds';

let form!: UseFormReturn<Values>;
const adopted: number[] = [];

let shownStatus = 'idle';
const readProposalDraftSaveStatus = () => shownStatus;

function Form({
  published = false,
  extra,
  leftOut,
  heldBack,
}: {
  published?: boolean;
  extra?: Record<string, unknown>;
  leftOut?: readonly string[];
  heldBack?: readonly string[];
}) {
  // What the form header shows.
  shownStatus = useProposalDraftSaveStatus();
  form = useForm<Values>({
    defaultValues: useProposalDraftDefaults(
      'deploy-funds',
      {
        title: '',
        description: '',
      },
      heldBack,
    ),
  });
  // As a form that tells what the person changed: it reads which fields are marked.
  void form.formState.dirtyFields;
  useProposalDraftAutosave(form, 'deploy-funds', published, extra, leftOut);
  return null;
}

function tree(
  props: React.ComponentProps<typeof Form> = {},
  resumed: ProposalDraftRecord | null = null,
  withGate = true,
) {
  const value: ProposalDraftContextValue = {
    spaceSlug: 'vault-test',
    resumed,
    adopt: (id) => adopted.push(id),
  };
  return withGate ? (
    <ProposalDraftContext.Provider value={value}>
      <Form {...props} />
    </ProposalDraftContext.Provider>
  ) : (
    <Form {...props} />
  );
}

/** What the browser reports when the person presses a key: heard by the hook's listener. */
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

const resumedDraft = (): ProposalDraftRecord =>
  ({
    id: 7,
    spaceId: 3,
    spaceSlug: 'vault-test',
    spaceTitle: 'Vault Test',
    proposalType: 'deploy-funds',
    title: 'Fund the garden',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
    payload: { title: 'Fund the garden', description: 'Soil' },
  } as ProposalDraftRecord);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(window, 'addEventListener');
  adopted.length = 0;
  setProposalDraftSaveStatus('idle');
  auth.user = { id: 'u1' };
  mocks.save.mockResolvedValue({
    ok: true,
    id: 12,
    updatedAt: '2026-12-05T10:00:00.000Z',
  });
  mocks.remove.mockResolvedValue(true);
  window.history.replaceState(null, '', PATH);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useProposalDraftAutosave', () => {
  it('saves nothing for a form the person did not touch, whatever the form sets by itself', async () => {
    render(tree());
    act(() => form.setValue('description', 'Filled in by the form'));
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('the first change the person makes creates the draft and puts it in the address', async () => {
    render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund the garden'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'vault-test',
        proposalType: 'deploy-funds',
        payload: { title: 'Fund the garden', description: '' },
      }),
    );
    expect(mocks.save.mock.calls[0]![0].draftId).toBeUndefined();
    expect(window.location.search).toBe('?draft=12');
    expect(adopted).toEqual([12]);
  });

  it('later changes update that draft; nothing is created twice', async () => {
    render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    await wait();
    personTypes();
    act(() => form.setValue('title', 'Fund the garden'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1]![0]).toMatchObject({
      draftId: 12,
      payload: { title: 'Fund the garden' },
    });
  });

  it('mounting twice (strict mode) makes one draft', async () => {
    render(<React.StrictMode>{tree()}</React.StrictMode>);
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it('a date is stored as text, and the ids the server sets are left out', async () => {
    render(tree());
    personTypes();
    act(() => {
      form.setValue('when', new Date('2027-01-02T03:04:05.000Z'));
      form.setValue('spaceId' as 'title', 9 as unknown as string);
    });
    await wait();
    expect(mocks.save.mock.calls[0]![0].payload).toEqual({
      title: '',
      description: '',
      when: '2027-01-02T03:04:05.000Z',
    });
  });

  it('a list of spaces the form copies into itself is never sent, so the save is not refused as too large', async () => {
    render(tree());
    // What the token forms do when they open: every space, in a hidden value.
    const spaces = Array.from({ length: 600 }, (_, index) => ({
      id: index,
      title: `Space number ${index}`,
      description: 'What this space is for, at some length. '.repeat(12),
      address: `0x${index.toString(16).padStart(40, '0')}`,
      web3SpaceId: index,
    }));
    act(() =>
      form.setValue(
        'spacesForWhitelistResolution' as 'title',
        spaces as unknown as string,
      ),
    );
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();

    personTypes();
    act(() => form.setValue('title', 'Garden token'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    const sent = mocks.save.mock.calls[0]![0].payload;
    expect(sent).toEqual({ title: 'Garden token', description: '' });
    expect(JSON.stringify(sent).length).toBeLessThan(1_000);
    // The form itself still holds the list for submitting.
    expect(
      (form.getValues() as Record<string, unknown>)
        .spacesForWhitelistResolution,
    ).toHaveLength(600);
  });

  it('state the form holds outside its values is saved with them', async () => {
    const view = render(tree({ extra: { sectionKeys: [] } }));
    personTypes();
    view.rerender(tree({ extra: { sectionKeys: ['mission'] } }));
    await wait();
    expect(mocks.save.mock.calls[0]![0].payload).toMatchObject({
      sectionKeys: ['mission'],
    });
  });

  it('values the form reads from live data are left out of the draft', async () => {
    render(tree({ leftOut: ['description'] }));
    personTypes();
    act(() => {
      form.setValue('title', 'Fund');
      form.setValue('description', 'Read from the token');
    });
    await wait();
    const { payload } = mocks.save.mock.calls[0]![0];
    expect(payload).toEqual({ title: 'Fund' });
    // The form itself keeps the value.
    expect(form.getValues('description')).toBe('Read from the token');
  });

  it('a value that is no longer left out is saved, though the form values are the same', async () => {
    const view = render(tree({ leftOut: ['description'] }));
    personTypes();
    act(() => {
      form.setValue('title', 'Fund');
      form.setValue('description', 'Soil');
    });
    await wait();
    expect(mocks.save.mock.calls[0]![0].payload).toEqual({ title: 'Fund' });

    // The form now counts the description as the person's change.
    view.rerender(tree({ leftOut: [] }));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save.mock.calls[1]![0].payload).toEqual({
      title: 'Fund',
      description: 'Soil',
    });
  });

  it('a resumed draft value the form holds back is not a starting value, and the draft keeps it', async () => {
    const resumed = resumedDraft();
    render(tree({ heldBack: ['description'] }, resumed));
    expect(form.getValues()).toMatchObject({
      title: 'Fund the garden',
      description: '',
    });
    // Put back by the form as a change, it counts as one.
    act(() => form.setValue('description', 'Soil', { shouldDirty: true }));
    expect(form.formState.dirtyFields).toMatchObject({ description: true });
    expect(resumed.payload).toEqual({
      title: 'Fund the garden',
      description: 'Soil',
    });
  });

  it('a resumed draft fills the form, is not written by opening it, and is updated in place', async () => {
    render(tree({}, resumedDraft()));
    expect(form.getValues()).toMatchObject({
      title: 'Fund the garden',
      description: 'Soil',
    });
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();

    mocks.save.mockResolvedValue({
      ok: true,
      id: 7,
      updatedAt: '2026-12-05T10:00:00.000Z',
    });
    personTypes();
    act(() => form.setValue('title', 'Fund the orchard'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({
      draftId: 7,
      payload: { title: 'Fund the orchard', description: 'Soil' },
    });
  });

  it('each save names the save it builds on: the loaded draft first, then its own', async () => {
    render(tree({}, resumedDraft()));
    mocks.save.mockResolvedValueOnce({
      ok: true,
      id: 7,
      updatedAt: '2026-12-05T10:00:00.000Z',
    });
    personTypes();
    act(() => form.setValue('title', 'Fund the orchard'));
    await wait();
    personTypes();
    act(() => form.setValue('title', 'Fund the orchard now'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(2);
    // The time the draft was loaded with, then the time of this form's own save.
    expect(mocks.save.mock.calls[0]![0].expectedUpdatedAt).toBe(
      '2026-12-02T00:00:00.000Z',
    );
    expect(mocks.save.mock.calls[1]![0].expectedUpdatedAt).toBe(
      '2026-12-05T10:00:00.000Z',
    );
  });

  it('a draft the form made is updated on top of its own create', async () => {
    render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    await wait();
    personTypes();
    act(() => form.setValue('title', 'Fund the garden'));
    await wait();
    expect(mocks.save.mock.calls[1]![0]).toMatchObject({
      draftId: 12,
      expectedUpdatedAt: '2026-12-05T10:00:00.000Z',
    });
  });

  it('a draft saved elsewhere is not overwritten: the form keeps its values and sends nothing more', async () => {
    render(tree({}, resumedDraft()));
    mocks.save.mockResolvedValue({ ok: false, status: 409 });
    personTypes();
    act(() => form.setValue('title', 'Older text from this form'));
    await wait();
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(readProposalDraftSaveStatus()).toBe('error');

    personTypes();
    act(() => form.setValue('description', 'More from this form'));
    await wait(60 * 60_000);
    // No second update, and no create of a second draft.
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]![0].draftId).toBe(7);
    expect(form.getValues()).toMatchObject({
      title: 'Older text from this form',
      description: 'More from this form',
    });
    expect(window.location.search).toBe('');
    expect(adopted).toEqual([]);
  });

  it('publishing removes the draft, once', async () => {
    const view = render(tree({}, resumedDraft()));
    view.rerender(tree({ published: true }, resumedDraft()));
    await wait(0);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.remove).toHaveBeenCalledWith(
      expect.objectContaining({
        spaceSlug: 'vault-test',
        draftId: 7,
        keepalive: true,
      }),
    );
    // Nothing is saved after that, so no draft comes back.
    personTypes();
    act(() => form.setValue('title', 'Again'));
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('a form that was published without ever being a draft removes nothing', async () => {
    const view = render(tree());
    view.rerender(tree({ published: true }));
    await wait(0);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('a submission that fails keeps the draft', async () => {
    const view = render(tree({}, resumedDraft()));
    view.rerender(tree({ published: false }, resumedDraft()));
    await wait(60_000);
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('leaving the form saves what is waiting, on a request that outlives the page', async () => {
    const view = render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    view.unmount();
    await wait(0);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]![0]).toMatchObject({
      keepalive: true,
      payload: { title: 'Fund' },
    });
  });

  it('a save that answers after the form is gone does not touch the address of the next page', async () => {
    let answer!: (reply: { ok: true; id: number }) => void;
    mocks.save.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const view = render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    view.unmount();
    window.history.replaceState(null, '', '/en/dho/vault-test/quests/new');
    await act(async () => answer({ ok: true, id: 12 }));
    expect(window.location.pathname).toBe('/en/dho/vault-test/quests/new');
    expect(window.location.search).toBe('');
    expect(adopted).toEqual([]);
    // The list of drafts is still told that there is a new one.
    expect(mocks.mutate).toHaveBeenCalled();
  });

  it('closing the tab saves what is waiting', async () => {
    render(tree());
    personTypes();
    act(() => form.setValue('title', 'Fund'));
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await wait(0);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.save.mock.calls[0]![0].keepalive).toBe(true);
  });

  it('saves nothing for someone who is not signed in', async () => {
    auth.user = null;
    render(tree());
    expect(
      vi
        .mocked(window.addEventListener)
        .mock.calls.some(([name]) => name === 'keydown'),
    ).toBe(false);
    act(() => form.setValue('title', 'Fund'));
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it('saves nothing outside the draft gate (a create form elsewhere)', async () => {
    render(tree({}, null, false));
    act(() => form.setValue('title', 'Fund'));
    await wait(60_000);
    expect(mocks.save).not.toHaveBeenCalled();
    expect(form.getValues('title')).toBe('Fund');
  });
});
