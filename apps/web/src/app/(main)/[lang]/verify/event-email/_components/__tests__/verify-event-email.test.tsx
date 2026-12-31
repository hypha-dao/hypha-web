// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../../../../packages/i18n/src/messages/en.json';

vi.mock('@hypha-platform/ui', () => ({
  Container: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode;
    onClick?: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
// The component is compiled with the classic JSX runtime under vitest.
(globalThis as { React?: typeof React }).React = React;

import { VerifyEventEmail } from '../verify-event-email';

const fetchMock = vi.fn();
const shown = {
  ok: true,
  title: 'Episode',
  email: 'other@example.test',
  contactConsent: true,
};
const answer = (body: unknown) => ({ json: async () => body });
const sent = () =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
const show = (token = 't') =>
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <VerifyEventEmail eventSlug="episode" token={token} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the page of the link', () => {
  it('confirms only when the button is pressed', async () => {
    fetchMock.mockResolvedValue(answer({ ...shown, state: 'ready' }));
    show();
    const button = await screen.findByRole('button', { name: 'Confirm' });
    expect(sent()).toEqual([{ token: 't', lang: 'en', confirm: false }]);
    expect(screen.getByText(/Episode.*other@example\.test/)).toBeTruthy();
    expect(screen.getByText(/future events and news/)).toBeTruthy();

    fetchMock.mockResolvedValue(answer({ ...shown, state: 'done' }));
    fireEvent.click(button);
    await screen.findByText('Your email is confirmed');
    expect(sent()[1]).toMatchObject({ confirm: true });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      '/en/events/episode',
    );
  });

  it('does not mention news to someone who did not agree to it', async () => {
    fetchMock.mockResolvedValue(
      answer({ ...shown, contactConsent: false, state: 'ready' }),
    );
    show();
    await screen.findByRole('button', { name: 'Confirm' });
    expect(screen.queryByText(/future events and news/)).toBeNull();
  });

  it.each([
    ['expired', 'This link has expired'],
    ['invalid', 'This link does not work any more'],
    ['internal', 'Something went wrong'],
  ])('explains a link that is %s', async (reason, title) => {
    fetchMock.mockResolvedValue(answer({ ok: false, reason }));
    show();
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks nothing without a token', async () => {
    show('');
    await waitFor(() =>
      expect(screen.getByText('This link does not work any more')).toBeTruthy(),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
