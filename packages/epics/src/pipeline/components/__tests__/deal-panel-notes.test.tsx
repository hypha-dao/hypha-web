// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DealPanel } from '../deal-panel';

const h = vi.hoisted(() => ({
  deal: {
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
  } as Record<string, unknown>,
}));

vi.mock('@hypha-platform/core/client', () => ({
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
    patchDeal: vi.fn(),
    deleteDeal: vi.fn(),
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
}));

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

describe('DealPanel notes field', () => {
  it('updates the Notes textarea when deal.notes changes', () => {
    const useMembers = (() => ({
      persons: { data: [] },
    })) as never;
    const { getByTestId, rerender } = render(
      <DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />,
    );
    expect(
      (getByTestId('deal-panel-notes') as HTMLTextAreaElement).defaultValue,
    ).toBe('notes-sentinel-alpha');

    h.deal = { ...h.deal, notes: 'notes-sentinel-beta' };
    rerender(<DealPanel spaceSlug="s1" dealId={7} useMembers={useMembers} />);
    expect(
      (getByTestId('deal-panel-notes') as HTMLTextAreaElement).defaultValue,
    ).toBe('notes-sentinel-beta');
  });
});
