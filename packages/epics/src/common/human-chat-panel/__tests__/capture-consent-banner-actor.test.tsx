// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HumanChatPanelCaptureConsentBanner } from '../human-chat-panel-capture-consent-banner';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values?.actor ? `${key}:${values.actor}` : key,
}));

/** The Hypha profile lookup: empty while it loads, or when no person is found. */
const resolved = { label: '' };
vi.mock('../use-resolved-matrix-member-label', () => ({
  useResolvedMatrixMemberLabel: () => resolved.label,
}));

const BRIDGED_ID = '@prod_privy_did_privy_cmabc123xyz:matrix.example.org';

function consent(actor: string) {
  return {
    actor,
    actorUserId: BRIDGED_ID,
    mode: 'recording_with_transcript' as const,
    isLocalInitiator: false,
    paused: false,
  };
}

afterEach(() => {
  cleanup();
  resolved.label = '';
});

/**
 * #2856: the room's capture actor is the raw Matrix label, which for a bridged member is
 * the shortened Privy id (or the full MXID). It must never reach the banner.
 */
describe('capture consent banner actor', () => {
  it.each([
    BRIDGED_ID,
    '@prod_privy_d…123xyz:matrix.example.org',
    'did:privy:cmabc123xyz',
  ])(
    'does not show a Privy id (%s) while the profile is unresolved',
    (actor) => {
      render(<HumanChatPanelCaptureConsentBanner consent={consent(actor)} />);
      const text = screen.getByRole('status').textContent ?? '';
      expect(text).not.toMatch(/privy/i);
      expect(text).toContain(
        'callCaptureConsentRemote:callCaptureConsentActorFallback',
      );
    },
  );

  it('shows the resolved Hypha name', () => {
    resolved.label = 'Ada Lovelace';
    render(
      <HumanChatPanelCaptureConsentBanner consent={consent(BRIDGED_ID)} />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      'callCaptureConsentRemote:Ada Lovelace',
    );
  });

  it('keeps a real Matrix display name as the fallback', () => {
    render(<HumanChatPanelCaptureConsentBanner consent={consent('Grace')} />);
    expect(screen.getByRole('status').textContent).toContain(
      'callCaptureConsentRemote:Grace',
    );
  });
});
