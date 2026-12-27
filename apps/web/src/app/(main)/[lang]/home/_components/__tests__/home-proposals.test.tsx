// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FIXED_NOW,
  MockLink,
  homeProposal,
  translate,
} from './home-test-utils';

vi.mock('next-intl', () => ({
  useTranslations: () => translate,
  useNow: () => FIXED_NOW,
}));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock('@hypha-platform/epics', () => ({
  SPACE_SECTION_NAV_ICONS: {
    agreements: () => <svg data-testid="section-icon-agreements" />,
    quests: () => <svg data-testid="section-icon-quests" />,
    coherence: () => <svg data-testid="section-icon-coherence" />,
    calendar: () => <svg data-testid="section-icon-calendar" />,
  },
  resolveSpaceDisplayLogoUrl: () => null,
}));
vi.mock('@hypha-platform/core/client', () => ({
  DOCUMENT_LABEL_BADGE_KEYS: { Contribution: 'labels.contribution' },
  normalizeProposalDocumentLabel: (label?: string) => label ?? null,
}));

import { HomeProposalsSection } from '../home-proposals';

function renderSection(
  proposals = [homeProposal()],
  onOpen = vi.fn(),
  failed = false,
) {
  render(
    <HomeProposalsSection
      lang="en"
      proposals={proposals}
      loading={false}
      failed={failed}
      onRetry={() => undefined}
      onOpen={onOpen}
    />,
  );
  return onOpen;
}

describe('HomeProposalsSection', () => {
  afterEach(cleanup);

  it('shows space, title, type and time left with no tally or vote buttons', () => {
    renderSection();
    const row = screen.getByTestId('home-proposal-row');
    expect(row.textContent).toContain('Hypha Tokenomics');
    expect(row.textContent).toContain(
      'Open a seasonal contributor rewards window',
    );
    expect(row.textContent).toContain('labels.contribution');
    expect(row.textContent).toContain('timeLeftDaysHours:{"days":1,"hours":8}');
    expect(row.textContent).not.toMatch(/vote|quorum|unity/i);
  });

  it('opens the proposal instead of voting inline', () => {
    const proposal = homeProposal();
    const onOpen = renderSection([proposal]);
    fireEvent.click(screen.getByTestId('home-proposal-row'));
    expect(onOpen).toHaveBeenCalledWith(proposal);
  });

  it('carries the proposals anchor and the total in the heading', () => {
    renderSection([homeProposal(), homeProposal({ id: 702, slug: 'other' })]);
    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading.id).toBe('proposals');
    expect(heading.textContent).toContain('proposalsTitle:{"count":2}');
  });

  it('shows frame 02 when nothing needs a vote: (0), caught up, view agreements', () => {
    renderSection([]);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toContain(
      'proposalsTitle:{"count":0}',
    );
    expect(screen.getByText('proposalsEmptyTitle')).toBeTruthy();
    expect(screen.getByText('proposalsEmptyBody')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'viewAgreements' }).getAttribute('href'),
    ).toBe('/en/home/proposals');
    expect(screen.queryByTestId('home-proposal-row')).toBeNull();
  });

  it('keeps the section with a retry when the list failed to load', () => {
    const onRetry = vi.fn();
    render(
      <HomeProposalsSection
        lang="en"
        proposals={[]}
        loading={false}
        failed
        onRetry={onRetry}
        onOpen={() => undefined}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain(
      'couldNotLoad:{"section":"sectionProposals"}',
    );
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
