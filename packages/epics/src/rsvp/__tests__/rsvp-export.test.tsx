// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../i18n/src/messages/en.json';
import { announceRsvp } from '../page-events';
import { createRsvpApi } from '../rsvp-api';
import { RsvpExport } from '../rsvp-export';

const STATE = {
  attendance: 'live' as const,
  picks: {},
  editable: true,
  registered: false,
};
const exportAll = vi.fn();
const announce = (organiser: boolean) =>
  act(async () => announceRsvp({ ...STATE, organiser }));
const button = () => screen.queryByRole('button');

beforeEach(() => {
  exportAll.mockReset();
  // jsdom has neither.
  URL.createObjectURL = () => 'blob:file';
  URL.revokeObjectURL = () => {};
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <RsvpExport api={{ exportAll }} />
    </NextIntlClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('RsvpExport', () => {
  it('shows only while the form says the account is an organiser', async () => {
    expect(button()).toBeNull();
    await announce(false);
    expect(button()).toBeNull();
    await announce(true);
    expect(button()).not.toBeNull();
    await announce(false);
    expect(button()).toBeNull();
  });

  it('saves the file with the name the server gave', async () => {
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(`${this.download} ${this.href}`);
    });
    exportAll.mockResolvedValue({
      ok: true,
      value: { filename: 'rsvps-demo.csv', content: new Blob(['x']) },
    });
    await announce(true);
    await act(async () => void fireEvent.click(button()!));
    expect(saved).toEqual(['rsvps-demo.csv blob:file']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('saves nothing once the account has left', async () => {
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    let finish = (_answer: unknown) => {};
    exportAll.mockReturnValue(new Promise((done) => (finish = done)));
    await announce(true);
    await act(async () => void fireEvent.click(button()!));
    cleanup();
    await act(async () =>
      finish({
        ok: true,
        value: { filename: 'rsvps-demo.csv', content: new Blob(['x']) },
      }),
    );
    expect(click).not.toHaveBeenCalled();
  });

  it('says when it failed, and lets the organiser try again', async () => {
    exportAll.mockResolvedValue({ ok: false, error: 'network' });
    await announce(true);
    await act(async () => void fireEvent.click(button()!));
    expect(screen.getByRole('alert').textContent).toBe(
      messages.Rsvp.organiser.failed,
    );
    expect(button()!.hasAttribute('disabled')).toBe(false);
  });
});

describe('the export request', () => {
  it('carries the sign-in and keeps the file byte for byte', async () => {
    const content = new Blob(['\uFEFF"a"\r\n']);
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({
        'Content-Disposition': 'attachment; filename="rsvps-demo.csv"',
      }),
      blob: async () => content,
    });
    vi.stubGlobal('fetch', fetch);
    const answer = await createRsvpApi('demo', async () => 'token').exportAll();
    expect(answer).toEqual({
      ok: true,
      value: { filename: 'rsvps-demo.csv', content },
    });
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/rsvp/demo/export',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer token' }),
      }),
    );
  });

  it('gives the error of a refusal', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: 'not_organiser' }, { status: 403 }),
        ),
    );
    expect(
      await createRsvpApi('demo', async () => 'token').exportAll(),
    ).toEqual({ ok: false, error: 'not_organiser' });
  });
});
