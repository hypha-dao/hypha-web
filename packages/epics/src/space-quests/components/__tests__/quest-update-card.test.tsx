// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuestUpdateRecord } from '@hypha-platform/core/client';
import { QuestUpdateCard } from '../quest-update-card';

const intl = vi.hoisted(() => ({ locale: 'en' }));

vi.mock('next-intl', () => ({
  useLocale: () => intl.locale,
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'updates.before': 'Before',
      'updates.after': 'After',
      'updates.showChanges': 'Show changes',
      'updates.hideChanges': 'Hide changes',
      'updates.aiAgent': 'AI Agent',
    };
    return labels[key] ?? key;
  },
}));

function update(
  partial: Partial<QuestUpdateRecord> & Pick<QuestUpdateRecord, 'id' | 'text'>,
): QuestUpdateRecord {
  return {
    questId: 1,
    authorPersonId: 7,
    authorName: 'Ada Lovelace',
    authorAvatarUrl: null,
    kind: 'post',
    origin: { kind: 'app', clientLabel: null },
    milestoneOrder: null,
    milestoneLabel: null,
    links: [],
    change: null,
    createdAt: '2026-11-09T15:04:00.000Z',
    ...partial,
  };
}

class LoadedImage {
  complete = true;
  naturalWidth = 8;
  private currentSrc = '';
  get src() {
    return this.currentSrc;
  }
  set src(value: string) {
    this.currentSrc = value;
  }
  addEventListener() {}
  removeEventListener() {}
}

describe('quest update card', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    intl.locale = 'en';
  });

  it('uses one card for creation, activation, and edits', () => {
    render(
      <div>
        <QuestUpdateCard
          update={update({ id: 1, text: 'created the quest' })}
        />
        <QuestUpdateCard
          update={update({
            id: 2,
            text: 'Quest proposal accepted — Quest is now Active.',
          })}
        />
        <QuestUpdateCard
          update={update({
            id: 3,
            kind: 'edit_event',
            text: 'Updated Goal.',
            change: {
              entity: 'quest',
              field: 'goal',
              action: 'updated',
              format: 'text',
              before: 'Old goal',
              after: 'New goal',
            },
          })}
        />
      </div>,
    );

    const cards = screen.getAllByTestId('quest-update-card');
    expect(cards).toHaveLength(3);
    expect(screen.queryByTestId('quest-update-edit-event')).toBeNull();
    for (const card of cards) {
      expect(
        card.querySelector('[data-testid="quest-update-avatar"]'),
      ).toBeTruthy();
      expect(
        card.querySelector('.text-\\[13px\\].font-semibold')?.className,
      ).toContain('text-[13px]');
    }
    expect(screen.getByText('created the quest')).toBeTruthy();
    expect(
      screen.getByText('Quest proposal accepted — Quest is now Active.'),
    ).toBeTruthy();
    expect(screen.getByText('Updated Goal.')).toBeTruthy();
    expect(screen.queryByText('Before')).toBeNull();
    expect(screen.queryByText('New goal')).toBeNull();
    const toggle = screen.getByTestId('quest-update-change-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Before')).toBeTruthy();
    expect(screen.getByText('New goal')).toBeTruthy();
  });

  it('renders a goal before block with the same markdown as after', () => {
    render(
      <QuestUpdateCard
        update={update({
          id: 6,
          kind: 'edit_event',
          text: 'Updated Goal.',
          change: {
            entity: 'quest',
            field: 'goal',
            action: 'updated',
            format: 'text',
            before: 'Keep \\[QA\\] and *draft*',
            after: 'Ship **live** today',
          },
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('quest-update-change-toggle'));
    const before = screen.getByTestId('quest-update-before');
    const after = screen.getByTestId('quest-update-after');
    expect(before.querySelector('p')?.className).toBe(
      after.querySelector('p')?.className,
    );
    expect(before.querySelector('div')?.className).toBe(
      after.querySelector('div')?.className,
    );
    expect(before.querySelector('div')?.className).toContain('leading-relaxed');
    expect(before.querySelector('div')?.className).toContain('text-foreground');
    expect(before.className).not.toContain('text-neutral-11');
    expect(before.textContent).toContain('Keep [QA]');
    expect(before.textContent).not.toContain('\\');
    expect(before.querySelector('em')?.textContent).toBe('draft');
    expect(after.querySelector('strong')?.textContent).toBe('live');
  });

  it('shows a longer update with its Markdown, not as one paragraph', () => {
    render(
      <QuestUpdateCard
        update={update({
          id: 8,
          text: [
            'RSVP form is live.',
            '',
            'Next:',
            '- **Reminder** email',
            '- Export as `rsvps.csv`',
            '',
            '```',
            'pnpm test',
            'pnpm build',
            '```',
          ].join('\n'),
        })}
      />,
    );
    const body = screen.getByTestId('quest-update-body');
    expect(
      [...body.querySelectorAll('p')].map((node) => node.textContent),
    ).toEqual(['RSVP form is live.', 'Next:']);
    expect(
      [...body.querySelectorAll('li')].map((node) => node.textContent),
    ).toEqual(['Reminder email', 'Export as rsvps.csv']);
    expect(body.querySelector('li strong')?.textContent).toBe('Reminder');
    expect(body.querySelector('li code')?.textContent).toBe('rsvps.csv');
    expect(body.querySelector('pre code')?.textContent).toBe(
      'pnpm test\npnpm build\n',
    );
    expect(body.textContent).not.toContain('**');
    expect(body.textContent).not.toContain('```');
  });

  it('names the day only where the card is not under a day heading', () => {
    vi.stubEnv('TZ', 'UTC');
    const posted = update({
      id: 9,
      text: 'Posted',
      createdAt: '2026-11-09T15:04:00.000Z',
    });
    const { rerender } = render(<QuestUpdateCard update={posted} />);
    expect(screen.getByTestId('quest-update-time').textContent).toMatch(
      /^3:04\sPM$/,
    );

    rerender(<QuestUpdateCard update={posted} showDate />);
    expect(screen.getByTestId('quest-update-time').textContent).toMatch(
      /^Nov 9 · 3:04\sPM$/,
    );
  });

  it('writes the day the way the active locale does', () => {
    vi.stubEnv('TZ', 'UTC');
    const posted = update({
      id: 10,
      text: 'Posted',
      createdAt: '2026-11-09T15:04:00.000Z',
    });
    intl.locale = 'de';
    render(<QuestUpdateCard update={posted} showDate />);
    // German puts the day first: "9. Nov." where English has "Nov 9".
    expect(screen.getByTestId('quest-update-time').textContent).toMatch(
      /^9\. Nov\.? · 3:04\sPM$/,
    );
    cleanup();

    intl.locale = 'fr';
    render(<QuestUpdateCard update={posted} showDate />);
    expect(screen.getByTestId('quest-update-time').textContent).toMatch(
      /^9 nov\.? · 3:04\sPM$/,
    );
  });

  it('still shows a link stored on an existing update', () => {
    render(
      <QuestUpdateCard
        update={update({
          id: 7,
          text: 'Notes',
          links: [
            {
              label: 'Checklist',
              url: 'https://example.com/notes',
              kind: 'link',
            },
          ],
        })}
      />,
    );
    const link = screen.getByRole('link', { name: /Checklist/ });
    expect(link.getAttribute('href')).toBe('https://example.com/notes');
  });

  it('shows the profile picture and the user icon fallback', () => {
    vi.stubGlobal('Image', LoadedImage);
    const { rerender } = render(
      <QuestUpdateCard
        update={update({
          id: 1,
          text: 'Posted',
          authorAvatarUrl: 'https://example.com/ada.png',
        })}
      />,
    );
    expect(
      screen
        .getByTestId('quest-update-avatar')
        .querySelector('img')
        ?.getAttribute('src'),
    ).toBe('https://example.com/ada.png');

    rerender(
      <QuestUpdateCard
        update={update({ id: 1, text: 'Posted', authorAvatarUrl: null })}
      />,
    );
    const avatar = screen.getByTestId('quest-update-avatar');
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.querySelector('svg')).toBeTruthy();
  });

  it('collapses long change text until it is expanded', () => {
    const ending = 'UNIQUE_END_TOKEN';
    render(
      <QuestUpdateCard
        update={update({
          id: 4,
          kind: 'edit_event',
          text: 'Updated Goal.',
          change: {
            entity: 'quest',
            field: 'goal',
            action: 'updated',
            format: 'text',
            before: 'Short',
            after: `${'word '.repeat(80)}${ending}`,
          },
        })}
      />,
    );
    expect(screen.queryByText(new RegExp(ending))).toBeNull();
    const toggle = screen.getByTestId('quest-update-change-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByText(new RegExp(ending))).toBeTruthy();
    const panel = screen.getByTestId('quest-update-change');
    expect(panel.className).toContain('max-h-60');
    expect(panel.className).toContain('overflow-y-auto');
  });

  it('keeps the summary when no change data was stored', () => {
    render(
      <QuestUpdateCard
        update={update({
          id: 5,
          kind: 'edit_event',
          text: 'Updated Scope.',
          change: null,
        })}
      />,
    );
    expect(screen.getByText('Updated Scope.')).toBeTruthy();
    expect(screen.queryByTestId('quest-update-change')).toBeNull();
  });

  it('shows the AI Agent label from the origin, only for the AI paths (#2724)', () => {
    const labelled = (kind: QuestUpdateRecord['origin']['kind']) => {
      render(
        <QuestUpdateCard
          update={update({
            id: 6,
            text: 'Updated Goal.',
            origin: { kind, clientLabel: null },
          })}
        />,
      );
      const found = screen.queryByTestId('quest-update-ai-label');
      const text = found?.textContent ?? null;
      cleanup();
      if (text !== null) expect(text).toBe('✦ AI Agent');
      return found !== null;
    };
    for (const kind of [
      'hypha_assistant',
      'mcp_client',
      'hypha_intelligence',
    ] as const) {
      expect(labelled(kind)).toBe(true);
    }
    for (const kind of [
      'app',
      'api_client',
      'space_key',
      'hypha_platform',
      'unknown',
    ] as const) {
      expect(labelled(kind)).toBe(false);
    }
  });
});
