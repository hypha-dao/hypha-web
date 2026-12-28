// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreContributorUpdateRecord } from '@hypha-platform/core/client';
import { CoreContributorActivityCard } from '../core-contributor-activity-card';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    const labels: Record<string, string> = {
      'activity.aiAgent': 'AI agent',
    };
    return labels[key] ?? key;
  },
}));

function update(
  partial: Partial<CoreContributorUpdateRecord> &
    Pick<CoreContributorUpdateRecord, 'id' | 'text'>,
): CoreContributorUpdateRecord {
  return {
    spaceId: 1,
    personId: 7,
    authorPersonId: 7,
    authorName: 'Ada Lovelace',
    authorAvatarUrl: null,
    links: [],
    origin: { kind: 'app', clientLabel: null },
    createdAt: '2026-12-28T15:04:00.000Z',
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

describe('core contributor activity card', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const stubImage = () =>
    vi.stubGlobal('Image', LoadedImage as unknown as typeof Image);

  it('shows the author, text and clock', () => {
    stubImage();
    render(
      <CoreContributorActivityCard
        update={update({ id: 1, text: 'Shipped the payouts table.' })}
      />,
    );
    expect(screen.getByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('Shipped the payouts table.')).toBeTruthy();
  });

  it('marks an AI-posted update', () => {
    stubImage();
    render(
      <CoreContributorActivityCard
        update={update({
          id: 2,
          text: 'Posted from the agent.',
          origin: { kind: 'mcp_client', clientLabel: 'Example AI' },
        })}
      />,
    );
    expect(
      screen.getByTestId('core-contributor-activity-ai-label').textContent,
    ).toContain('AI agent');
  });

  it('renders confirmed links', () => {
    stubImage();
    render(
      <CoreContributorActivityCard
        update={update({
          id: 3,
          text: 'Notes',
          links: [{ label: 'PR', url: 'https://github.com/example/pr/1' }],
        })}
      />,
    );
    const link = screen.getByRole('link', { name: /PR/ });
    expect(link.getAttribute('href')).toBe('https://github.com/example/pr/1');
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
