// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DealDetail } from '../deal-detail';

const h = vi.hoisted(() => ({
  patchDeal: vi.fn(() => Promise.resolve({})),
  deals: [] as Array<Record<string, unknown>>,
}));

vi.mock('@hypha-platform/core/client', () => ({
  useDeals: () => ({
    deals: h.deals,
    isLoading: false,
    error: null,
    refresh: vi.fn(),
  }),
  usePipelineConfig: () => ({
    tracks: [{ slug: 'Sales', name: 'Sales' }],
    stages: [{ slug: 'Identified', name: 'Identified' }],
    itemSingular: 'Opportunity',
  }),
  useDealMutations: () => ({
    patchDeal: h.patchDeal,
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({ number: (n: number) => String(n) }),
}));

vi.mock('../../../common/human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({
    mode: 'space',
    coherenceChannel: null,
    coherenceSlug: null,
    openCoherenceChat: vi.fn(),
    closeCoherenceChat: vi.fn(),
    closeHumanChatPanel: vi.fn(),
  }),
}));

vi.mock('../deal-panel', () => ({
  DealPanel: () => <div data-testid="deal-panel" />,
}));

vi.mock('@hypha-platform/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@hypha-platform/ui')>();
  return {
    ...actual,
    MarkdownSuspense: ({ children }: { children?: string }) => (
      <div>{children}</div>
    ),
  };
});

const useMembers = (() => ({
  persons: { data: [] },
  spaces: { data: [] },
  isLoading: false,
  updateMembers: async () => undefined,
})) as never;

function makeDeal(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    title: 'Acme deal',
    notes: 'notes-sentinel-alpha',
    pipelineSwimlane: 'Sales',
    pipelineStatus: 'Identified',
    currency: '$',
    value: 100,
    priority: 'medium',
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    chatRoomId: null,
    ...overrides,
  };
}

function renderDetail(
  dealOverrides: Record<string, unknown> = {},
  props: { readOnly?: boolean } = {},
) {
  h.deals.splice(0, h.deals.length, makeDeal(dealOverrides));
  return render(
    <DealDetail
      lang="en"
      spaceSlug="s1"
      dealId={7}
      useMembers={useMembers}
      humanChatEnabled={false}
      readOnly={props.readOnly}
    />,
  );
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  h.patchDeal.mockReset();
  h.patchDeal.mockImplementation(() => Promise.resolve({}));
  h.deals.splice(0, h.deals.length);
});

describe('DealDetail description edit', () => {
  it('shows an Edit button for an editable deal', () => {
    const { getByTestId, getByText } = renderDetail();
    expect(getByText('notes-sentinel-alpha')).toBeTruthy();
    const description = getByTestId('deal-description');
    expect(description.className).toContain('flex-1');
    expect(description.className).toContain('min-w-0');
    const button = getByTestId('deal-edit-description');
    expect(button.className).toContain('ml-auto');
    expect(button.className).toContain('shrink-0');
    expect(button.className).toContain('self-start');
    expect(button.parentElement?.className).toContain('items-center');
  });

  it('shows the Edit button when the deal has no notes', () => {
    const { getByTestId, queryByTestId } = renderDetail({ notes: null });
    expect(queryByTestId('deal-description')).toBeNull();
    const button = getByTestId('deal-edit-description');
    expect(button.className).toContain('ml-auto');
    expect(button.className).toContain('shrink-0');
    expect(button.className).toContain('self-start');
    const row = button.parentElement;
    expect(row?.className).toContain('flex');
    expect(row?.className).toContain('w-full');
    expect(row?.className).toContain('items-center');
    const spacer = row?.firstElementChild;
    expect(spacer).not.toBe(button);
    expect(spacer?.className).toContain('flex-1');
    expect(spacer?.className).toContain('min-w-0');
  });

  it('hides the Edit button when the pipeline is read-only', () => {
    const { queryByTestId, getByText } = renderDetail({}, { readOnly: true });
    expect(getByText('notes-sentinel-alpha')).toBeTruthy();
    expect(queryByTestId('deal-edit-description')).toBeNull();
    expect(queryByTestId('deal-description-editor')).toBeNull();
  });

  it('hides the Edit button in read-only even when there are no notes', () => {
    const { queryByTestId } = renderDetail({ notes: null }, { readOnly: true });
    expect(queryByTestId('deal-edit-description')).toBeNull();
    expect(queryByTestId('deal-description')).toBeNull();
  });

  it('saves through patchDeal with the new notes', async () => {
    const { getByTestId } = renderDetail();
    fireEvent.click(getByTestId('deal-edit-description'));
    fireEvent.change(getByTestId('deal-description-editor'), {
      target: { value: 'notes-sentinel-beta' },
    });
    fireEvent.click(getByTestId('deal-description-save'));
    await waitFor(() => {
      expect(h.patchDeal).toHaveBeenCalledTimes(1);
    });
    expect(h.patchDeal).toHaveBeenCalledWith(7, {
      notes: 'notes-sentinel-beta',
    });
  });

  it('keeps the editor open and shows saveFailed when patchDeal rejects', async () => {
    h.patchDeal.mockRejectedValueOnce(new Error('Failed to update deal: 500'));
    const { getByTestId } = renderDetail();
    fireEvent.click(getByTestId('deal-edit-description'));
    fireEvent.change(getByTestId('deal-description-editor'), {
      target: { value: 'notes-sentinel-beta' },
    });
    fireEvent.click(getByTestId('deal-description-save'));
    await waitFor(() => {
      expect(getByTestId('deal-description-save-error').textContent).toBe(
        'saveFailed',
      );
    });
    const editor = getByTestId(
      'deal-description-editor',
    ) as HTMLTextAreaElement;
    expect(editor.value).toBe('notes-sentinel-beta');
  });

  it('shows saveFailed when the rejected error has an empty message', async () => {
    h.patchDeal.mockRejectedValueOnce(new Error(''));
    const { getByTestId } = renderDetail();
    fireEvent.click(getByTestId('deal-edit-description'));
    fireEvent.change(getByTestId('deal-description-editor'), {
      target: { value: 'notes-sentinel-beta' },
    });
    fireEvent.click(getByTestId('deal-description-save'));
    await waitFor(() => {
      expect(getByTestId('deal-description-save-error').textContent).toBe(
        'saveFailed',
      );
    });
    expect(
      (getByTestId('deal-description-editor') as HTMLTextAreaElement).value,
    ).toBe('notes-sentinel-beta');
  });
});
