// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DealDetail } from '../deal-detail';

const h = vi.hoisted(() => ({
  deals: [] as Array<Record<string, unknown>>,
}));

vi.mock('@hypha-platform/core/client', async () => {
  const note = await import('../../../../../core/src/pipeline/deal-note');
  return {
    DEAL_NOTE_MARKDOWN_MAX: note.DEAL_NOTE_MARKDOWN_MAX,
    packDealNote: note.packDealNote,
    unpackDealNote: note.unpackDealNote,
    canonicalDealNote: note.canonicalDealNote,
    useJwt: () => ({ jwt: null }),
    useAttachmentUpload: () => ({
      upload: vi.fn(),
      isUploading: false,
    }),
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
      patchDeal: vi.fn(() => Promise.resolve({})),
    }),
  };
});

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

vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...rest}>{children}</button>
  ),
  Textarea: (props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => (
    <textarea {...props} />
  ),
  Skeleton: () => null,
  MarkdownSuspense: ({
    children,
    components,
  }: {
    children?: string;
    components?: {
      a?: React.ComponentType<{ href?: string; children?: React.ReactNode }>;
    };
  }) => {
    const Link = components?.a;
    const source = children ?? '';
    const match = source.match(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/);
    if (Link && match) {
      return (
        <div data-testid="deal-description-markdown">
          <Link href={match[2]}>{match[1]}</Link>
        </div>
      );
    }
    return <div data-testid="deal-description-markdown">{source}</div>;
  },
}));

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
    notes: 'See https://example.com/notes-sentinel for the brief.',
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

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  h.deals.splice(0, h.deals.length);
});

describe('DealDetail notes markdown', () => {
  it('renders a bare URL in the description as a clickable markdown link', () => {
    h.deals.push(makeDeal());
    const { getByTestId, getByRole } = render(
      <DealDetail
        lang="en"
        spaceSlug="s1"
        dealId={7}
        useMembers={useMembers}
        humanChatEnabled={false}
      />,
    );
    expect(getByTestId('deal-description')).toBeTruthy();
    const link = getByRole('link', {
      name: 'https://example.com/notes-sentinel',
    });
    expect(link.getAttribute('href')).toBe(
      'https://example.com/notes-sentinel',
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it('keeps an already-written markdown link clickable', () => {
    h.deals.push(
      makeDeal({
        notes: 'Read [the brief](https://example.com/brief-sentinel).',
      }),
    );
    const { getByRole } = render(
      <DealDetail
        lang="en"
        spaceSlug="s1"
        dealId={7}
        useMembers={useMembers}
        humanChatEnabled={false}
      />,
    );
    const link = getByRole('link', { name: 'the brief' });
    expect(link.getAttribute('href')).toBe(
      'https://example.com/brief-sentinel',
    );
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
