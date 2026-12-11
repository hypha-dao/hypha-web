// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEAL_NOTE_MARKDOWN_MAX } from '../../../../../core/src/pipeline/deal-note';
import { DealPanel } from '../deal-panel';

const h = vi.hoisted(() => {
  const alphaDeal = (): Record<string, unknown> => ({
    id: 7,
    title: 'Acme deal',
    notes: 'notes-sentinel-alpha',
    pipelineSwimlane: 'Sales',
    pipelineStatus: 'Identified',
    status: 'active',
    priority: 'medium',
    value: 100,
    currency: '$',
    country: null,
    region: 'Benelux',
    contacts: [],
    teamMemberIds: [],
    accountManagerId: null,
    successRate: null,
    nextAction: null,
    nextActionDate: null,
    tags: [],
    submissionDeadline: null,
    fundingRateSme: null,
    maxProjectSize: null,
    callReference: null,
    programme: null,
    expectedPartners: null,
    eligibilityNotes: null,
  });
  return {
    alphaDeal,
    deal: alphaDeal(),
    patchDeal: vi.fn(() => Promise.resolve({})),
  };
});

vi.mock('@hypha-platform/core/client', async () => {
  const note = await import('../../../../../core/src/pipeline/deal-note');
  return {
    DEAL_NOTE_MARKDOWN_MAX: note.DEAL_NOTE_MARKDOWN_MAX,
    packDealNote: note.packDealNote,
    unpackDealNote: note.unpackDealNote,
    canonicalDealNote: note.canonicalDealNote,
    DEAL_PRIORITIES: ['low', 'medium', 'high', 'critical'],
    DEAL_STATUSES: ['active', 'on_hold', 'won', 'lost', 'rejected'],
    currencyForCountry: () => '$',
    getDealProbability: () => 50,
    isGrantOrTenderSwimlane: () => false,
    resolveRegionForSpace: () => 'Benelux',
    resolveStatusAfterTrackChange: () => 'Identified',
    useDeals: () => ({
      deals: [h.deal],
      isLoading: false,
    }),
    useDealMutations: () => ({
      patchDeal: h.patchDeal,
      deleteDeal: vi.fn(() => Promise.resolve(true)),
      isDeleting: false,
    }),
    usePipelineConfig: () => ({
      regions: ['Benelux'],
      defaultRegion: 'Benelux',
      tracks: [{ slug: 'Sales', name: 'Sales' }],
      stages: [{ slug: 'Identified', name: 'Identified' }],
      probabilities: {},
      itemSingular: 'Opportunity',
      itemPlural: 'Opportunities',
    }),
    usePipelineSettings: () => ({ countryFocus: [] }),
  };
});

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('../country-select', () => ({
  CountrySelect: () => null,
}));

vi.mock('../space-member-select', () => ({
  SpaceMemberSelect: () => null,
}));

vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...rest}>{children}</button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
  Select: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Separator: () => null,
}));

afterEach(cleanup);

beforeEach(() => {
  h.deal = h.alphaDeal();
  h.patchDeal.mockReset();
  h.patchDeal.mockImplementation(() => Promise.resolve({}));
});

describe('DealPanel notes field', () => {
  const useMembers = (() => ({
    persons: { data: [] },
  })) as never;

  it('shows refreshed notes after a completed edit', async () => {
    const { getByTestId, rerender } = render(
      <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />,
    );
    const field = () => getByTestId('deal-panel-notes') as HTMLTextAreaElement;
    expect(field().value).toBe('notes-sentinel-alpha');

    fireEvent.change(field(), { target: { value: 'notes-sentinel-typed' } });
    await act(async () => {
      fireEvent.blur(field());
    });
    expect(field().value).toBe('notes-sentinel-typed');
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });

    h.deal = { ...h.deal, notes: 'notes-sentinel-beta' };
    rerender(<DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />);
    expect(field().value).toBe('notes-sentinel-beta');
  });

  it('keeps an in-progress Notes draft when saved notes refresh', () => {
    const { getByTestId, rerender } = render(
      <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />,
    );
    const field = () => getByTestId('deal-panel-notes') as HTMLTextAreaElement;
    expect(field().value).toBe('notes-sentinel-alpha');
    fireEvent.change(field(), { target: { value: 'notes-sentinel-typed' } });

    h.deal = { ...h.deal, notes: 'notes-sentinel-beta' };
    rerender(<DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />);
    expect(field().value).toBe('notes-sentinel-typed');
  });

  it('keeps the Notes draft when patchDeal rejects and saved notes roll back', async () => {
    h.patchDeal.mockRejectedValueOnce(new Error('save-sentinel-failed'));
    const { getByTestId, rerender } = render(
      <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />,
    );
    const field = () => getByTestId('deal-panel-notes') as HTMLTextAreaElement;
    expect(field().value).toBe('notes-sentinel-alpha');

    fireEvent.change(field(), { target: { value: 'notes-sentinel-typed' } });
    await act(async () => {
      fireEvent.blur(field());
    });
    await waitFor(() => {
      expect(h.patchDeal).toHaveBeenCalledTimes(1);
    });

    h.deal = { ...h.deal, notes: 'notes-sentinel-alpha' };
    rerender(<DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />);
    expect(field().value).toBe('notes-sentinel-typed');

    await act(async () => {
      fireEvent.blur(field());
    });
    await waitFor(() => {
      expect(h.patchDeal).toHaveBeenCalledTimes(2);
    });
    expect(h.patchDeal).toHaveBeenLastCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });
    expect(field().value).toBe('notes-sentinel-typed');
  });

  it('does not save a note longer than the markdown limit', async () => {
    const { getByTestId, getByRole } = render(
      <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />,
    );
    const field = getByTestId('deal-panel-notes');
    fireEvent.change(field, {
      target: { value: 'n'.repeat(DEAL_NOTE_MARKDOWN_MAX + 1) },
    });
    await act(async () => {
      fireEvent.blur(field);
    });
    expect(h.patchDeal).not.toHaveBeenCalled();
    expect(getByRole('alert').textContent).toBe('fields.notesTooLong');
  });
});
