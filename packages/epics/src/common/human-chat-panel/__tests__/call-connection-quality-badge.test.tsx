// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CallConnectionQualityState } from '@hypha-platform/core/client';

import { CallConnectionQualityBadge } from '../call-connection-quality-badge';
import {
  CallConnectionQualityProvider,
  useLocalCallConnectionLevel,
} from '../call-connection-quality-context';

const messages = {
  HumanChatPanel: {
    callConnectionPoorBadge: 'Unstable connection',
    callConnectionLostBadge: 'Connection lost, reconnecting',
  },
};

function renderWith(
  state: CallConnectionQualityState | undefined,
  ui: React.ReactNode,
) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <CallConnectionQualityProvider value={state}>
        {ui}
      </CallConnectionQualityProvider>
    </NextIntlClientProvider>,
  );
}

function LocalLevel() {
  return <span data-testid="local">{useLocalCallConnectionLevel()}</span>;
}

afterEach(cleanup);

describe('CallConnectionQualityBadge (#2799)', () => {
  const state: CallConnectionQualityState = {
    local: 'ok',
    remoteBySid: new Map([
      ['PA_poor', 'poor'],
      ['PA_lost', 'lost'],
    ]),
    localStatus: null,
  };

  it('renders nothing for a participant with a good connection', () => {
    const { container } = renderWith(
      state,
      <CallConnectionQualityBadge participantSid="PA_fine" />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing without a sid or outside a provider', () => {
    expect(
      renderWith(state, <CallConnectionQualityBadge participantSid="" />)
        .container.innerHTML,
    ).toBe('');
    cleanup();
    expect(
      render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <CallConnectionQualityBadge participantSid="PA_poor" />
        </NextIntlClientProvider>,
      ).container.innerHTML,
    ).toBe('');
  });

  it('labels a poor connection for tooltip and screen readers', () => {
    const { getByRole } = renderWith(
      state,
      <CallConnectionQualityBadge participantSid="PA_poor" />,
    );
    const badge = getByRole('img', { name: 'Unstable connection' });
    expect(badge.getAttribute('title')).toBe('Unstable connection');
    expect(badge.getAttribute('data-call-connection-quality')).toBe('poor');
  });

  it('labels a lost connection', () => {
    const { getByRole } = renderWith(
      state,
      <CallConnectionQualityBadge participantSid=" PA_lost " />,
    );
    expect(
      getByRole('img', { name: 'Connection lost, reconnecting' }).getAttribute(
        'data-call-connection-quality',
      ),
    ).toBe('lost');
  });

  it('exposes the local level to the banner', () => {
    const { getByTestId } = renderWith(
      { local: 'lost', remoteBySid: new Map(), localStatus: null },
      <LocalLevel />,
    );
    expect(getByTestId('local').textContent).toBe('lost');
  });
});
