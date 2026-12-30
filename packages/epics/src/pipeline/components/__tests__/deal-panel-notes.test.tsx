// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEAL_NOTE_MARKDOWN_MAX,
  packDealNote,
} from '../../../../../core/src/pipeline/deal-note';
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
  // The link popover renders in a portal, outside the field's DOM node.
  RichTextEditor: ({
    markdown,
    onChange,
  }: {
    markdown?: string;
    onChange?: (markdown: string) => void;
  }) => (
    <div>
      <button type="button" data-testid="notes-toolbar-button" />
      <textarea
        data-testid="notes-rich-text-editor"
        value={markdown ?? ''}
        onChange={(event) => onChange?.(event.target.value)}
      />
      {createPortal(
        <input data-testid="notes-link-popover-input" />,
        document.body,
      )}
    </div>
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

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
  h.deal = h.alphaDeal();
  h.patchDeal.mockReset();
  h.patchDeal.mockImplementation(() => Promise.resolve({}));
});

describe('DealPanel notes field', () => {
  const useMembers = (() => ({
    persons: { data: [] },
  })) as never;

  const panel = () => (
    <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />
  );
  const editor = () =>
    screen.getByTestId('notes-rich-text-editor') as HTMLTextAreaElement;
  const type = (value: string) =>
    fireEvent.change(editor(), { target: { value } });
  /** Lets the save that waits for focus to settle run. */
  const settle = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
  const leaveField = async () => {
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await settle();
  };

  it('edits notes in the rich-text editor, not a plain text box', () => {
    render(panel());
    const field = screen.getByTestId('deal-panel-notes');
    expect(field.contains(editor())).toBe(true);
    expect(field.querySelectorAll('textarea')).toHaveLength(1);
    expect(editor().value).toBe('notes-sentinel-alpha');
  });

  it('shows refreshed notes after a completed edit', async () => {
    const { rerender } = render(panel());
    editor().focus();
    type('notes-sentinel-typed');
    await leaveField();
    expect(editor().value).toBe('notes-sentinel-typed');
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });

    h.deal = { ...h.deal, notes: 'notes-sentinel-beta' };
    rerender(panel());
    expect(editor().value).toBe('notes-sentinel-beta');
  });

  it('waits to save until focus leaves the toolbar and the link popover', async () => {
    render(panel());
    editor().focus();
    type('notes-sentinel-typed');
    screen.getByTestId('notes-toolbar-button').focus();
    await settle();
    screen.getByTestId('notes-link-popover-input').focus();
    await settle();
    expect(h.patchDeal).not.toHaveBeenCalled();

    await leaveField();
    expect(h.patchDeal).toHaveBeenCalledTimes(1);
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });
  });

  it('saves an edit when the panel closes as focus leaves', () => {
    const { unmount } = render(panel());
    editor().focus();
    type('notes-sentinel-typed');
    act(() => editor().blur());
    unmount();
    expect(h.patchDeal).toHaveBeenCalledTimes(1);
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });
  });

  it('does not save when the notes did not change', async () => {
    render(panel());
    editor().focus();
    await leaveField();
    expect(h.patchDeal).not.toHaveBeenCalled();
  });

  it('keeps images, documents, and the video when the text changes', async () => {
    const media = {
      images: [{ name: 'roof.png', url: 'https://cdn.example/roof.png' }],
      documents: [{ name: 'quote.pdf', url: 'https://cdn.example/quote.pdf' }],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    };
    h.deal = { ...h.deal, notes: packDealNote('notes-sentinel-alpha', media) };
    render(panel());
    expect(editor().value).toBe('notes-sentinel-alpha');
    editor().focus();
    type('## notes-sentinel-heading');
    await leaveField();
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: packDealNote('## notes-sentinel-heading', media),
    });
  });

  it('keeps an in-progress Notes draft when saved notes refresh', () => {
    const { rerender } = render(panel());
    type('notes-sentinel-typed');

    h.deal = { ...h.deal, notes: 'notes-sentinel-beta' };
    rerender(panel());
    expect(editor().value).toBe('notes-sentinel-typed');
  });

  it('keeps text typed while an earlier save is in flight', async () => {
    let finishSave: (value: object) => void = () => undefined;
    h.patchDeal.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    const { rerender } = render(panel());
    editor().focus();
    type('notes-sentinel-first');
    await leaveField();
    type('notes-sentinel-second');
    await act(async () => finishSave({}));

    h.deal = { ...h.deal, notes: 'notes-sentinel-first' };
    rerender(panel());
    expect(editor().value).toBe('notes-sentinel-second');
  });

  it('keeps the Notes draft when patchDeal rejects and saved notes roll back', async () => {
    h.patchDeal.mockRejectedValueOnce(new Error('save-sentinel-failed'));
    const { rerender } = render(panel());
    editor().focus();
    type('notes-sentinel-typed');
    await leaveField();
    expect(h.patchDeal).toHaveBeenCalledTimes(1);

    h.deal = { ...h.deal, notes: 'notes-sentinel-alpha' };
    rerender(panel());
    expect(editor().value).toBe('notes-sentinel-typed');

    editor().focus();
    await leaveField();
    expect(h.patchDeal).toHaveBeenCalledTimes(2);
    expect(h.patchDeal).toHaveBeenLastCalledWith(7, {
      notes: 'notes-sentinel-typed',
    });
    expect(editor().value).toBe('notes-sentinel-typed');
  });

  it('does not save a note longer than the markdown limit', async () => {
    render(panel());
    editor().focus();
    type('n'.repeat(DEAL_NOTE_MARKDOWN_MAX + 1));
    await leaveField();
    expect(h.patchDeal).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('fields.notesTooLong');
  });
});
