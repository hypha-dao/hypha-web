// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RsvpEmail } from '@hypha-platform/core/server';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  sendEmail: vi.fn(),
  sendDueRsvpEmail: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/server', () => ({ after: mocks.after }));
vi.mock('@hypha-platform/notifications/server', () => ({
  sendEmail: mocks.sendEmail,
}));
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import('@hypha-platform/core/rsvp')),
  sendDueRsvpEmail: mocks.sendDueRsvpEmail,
  getAppBaseUrl: () => 'https://app.example.test',
  getAbsoluteAppUrl: (path: string) => `https://app.example.test${path}`,
}));
vi.mock('../../rsvp-http', () => ({ rsvpDb: () => 'db-sentinel' }));

import { routing } from '@hypha-platform/i18n/routing';
import { sendRsvpEmailLater, sendRsvpEmailLink } from '..';
import { renderRsvpEmail, renderRsvpEmailLink } from '../render';
import { eventsSender, guestTimeZone } from '../settings';

const JOIN_URL = 'https://meet.example.com/join?a=1&b=2';
const email: RsvpEmail = {
  kind: 'confirmation',
  to: 'guest@example.test',
  lang: 'en',
  firstName: 'Ada',
  attendance: 'live',
  title: 'Episode <0>',
  startsAt: new Date('2030-01-16T14:00:00Z'),
  timeZone: 'Europe/Lisbon',
  joinUrl: JOIN_URL,
  pageUrl: 'https://app.example.test/events/episode?lang=en',
  calendar: {
    googleUrl: 'https://calendar.google.com/calendar/render?text=x',
    icsUrl: 'https://app.example.test/api/v1/rsvp/episode/calendar/row.sig',
  },
  idempotencyKey: 'rsvp:row:confirmation:link',
};
const recording: RsvpEmail = {
  ...email,
  attendance: 'recording',
  joinUrl: null,
};
const render = async (
  over: Partial<RsvpEmail> = {},
  zone: string | null = null,
) => {
  const { subject, preheader, html } = await renderRsvpEmail(
    { ...email, ...over },
    zone,
    'https://app.example.test',
  );
  const page = new DOMParser().parseFromString(html, 'text/html');
  return {
    subject,
    preheader: preheader.replace(/\u202f/g, ' '),
    html,
    lang: page.documentElement.lang,
    text: page.body.textContent!.replace(/\u202f/g, ' '),
    links: [...page.querySelectorAll('a')].map((a) => a.getAttribute('href')),
  };
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('renderRsvpEmail', () => {
  it('confirms with the time, the link to join, the calendars and support', async () => {
    const { subject, preheader, text, links, html } = await render(
      {},
      'America/New_York',
    );
    expect(subject).toBe('You’re in: Episode <0>');
    expect(preheader).toBe('Wed, Jan 16, 2030, 2:00 PM GMT+0 (9:00 AM GMT-5)');
    expect(text).toContain('You’re in, Ada!');
    expect(text).toContain('Episode <0>');
    expect(text).toContain(
      'Event time: Wed, Jan 16, 2030, 2:00 PM GMT+0 (9:00 AM GMT-5)',
    );
    expect(html).toContain('(<i>');
    expect(text).toContain('You are joining live.');
    expect(text).toContain('Questions? Write to support@hypha.earth');
    expect(links).toEqual([
      JOIN_URL,
      email.calendar!.googleUrl,
      email.calendar!.icsUrl,
      email.pageUrl,
      'mailto:support@hypha.earth',
    ]);
  });

  it('shows the event’s time alone when the guest’s zone is not known', async () => {
    const { text } = await render();
    expect(text).toContain('Wed, Jan 16, 2030, 2:00 PM GMT+0');
    expect(text).not.toContain('GMT-');
  });

  it.each([
    [recording, 'Want to join live after all?'],
    [
      { ...email, joinUrl: null },
      'The link to join will appear on the event page',
    ],
  ])('says how to get the link when it has none', async (over, words) => {
    const { text, links } = await render(over);
    expect(text).toContain(words);
    expect(links).not.toContain(JOIN_URL);
  });

  it('brings the link to a guest who now comes live', async () => {
    const { subject, text, links } = await render({ kind: 'join_link' });
    expect(subject).toBe('Your link to join: Episode <0>');
    expect(text).toContain('Hi Ada, here is your link to join live.');
    expect(links).toContain(JOIN_URL);
  });

  it('escapes what people wrote', async () => {
    const { html } = await render({ firstName: '<img src=x>' });
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).not.toContain('<img src=x>');
  });

  it('does without the calendar links', async () => {
    const { text } = await render({ calendar: null });
    expect(text).not.toContain('Add to your calendar');
  });

  it.each(routing.locales)('is complete in %s', async (lang) => {
    const missing = vi.spyOn(console, 'error').mockImplementation(() => {});
    const all = [
      await render({ lang }),
      await render({ ...recording, lang }),
      await render({ lang, joinUrl: null }),
      await render({ lang, kind: 'join_link' }),
    ];
    const english = await render({});
    for (const one of all) {
      expect(one.lang).toBe(lang);
      expect(one.subject).toContain('Episode <0>');
      expect(one.text).toContain('support@hypha.earth');
      // A missing text shows as its key.
      expect(one.subject + one.text).not.toMatch(/Rsvp\.|email\.|saved\./);
      if (lang !== 'en') expect(one.text).not.toContain('All rights reserved');
    }
    if (lang !== 'en') expect(all[0]!.subject).not.toBe(english.subject);
    expect(missing).not.toHaveBeenCalled();
  });

  it('uses the base language of a region, and English for others', async () => {
    expect((await render({ lang: 'pt-br' })).lang).toBe('pt');
    expect((await render({ lang: 'ja' })).lang).toBe('en');
  });
});

describe('sendRsvpEmailLater', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('EVENTS_EMAIL_FROM', '');
  });

  it('sends after the answer, with private links and once per key', async () => {
    const request = new Request('https://app.example.test', {
      headers: { 'X-Time-Zone': 'America/New_York' },
    });
    const guest = { eventSlug: 'episode', sub: 'did:privy:a' };
    sendRsvpEmailLater(request, guest);
    expect(mocks.sendDueRsvpEmail).not.toHaveBeenCalled();

    mocks.sendDueRsvpEmail.mockImplementation((_guest, send) => send(email));
    await mocks.after.mock.calls[0]![0]();
    expect(mocks.sendDueRsvpEmail).toHaveBeenCalledWith(
      guest,
      expect.any(Function),
      { db: 'db-sentinel' },
    );
    expect(mocks.sendEmail).toHaveBeenCalledWith({
      to: 'guest@example.test',
      from: undefined,
      subject: 'You’re in: Episode <0>',
      preheader: expect.stringContaining('GMT-5'),
      html: expect.stringContaining('<!DOCTYPE html>'),
      trackClicks: false,
      includeUnsubscribed: true,
      idempotencyKey: 'rsvp:row:confirmation:link',
    });
  });
});

describe('the link that confirms an address', () => {
  const URL_ = 'https://app.example.test/en/verify/event-email?event=e&token=t';
  it.each(routing.locales)('is complete in %s', async (lang) => {
    const missing = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { subject, html } = await renderRsvpEmailLink(
      { title: 'Episode <0>', lang, url: URL_ },
      'https://app.example.test',
    );
    const page = new DOMParser().parseFromString(html, 'text/html');
    const text = page.body.textContent!;
    expect(page.documentElement.lang).toBe(lang);
    expect(subject).toContain('Episode <0>');
    expect(text).toContain('Episode <0>');
    // The button, and the same link as text.
    expect(page.querySelector(`a[href="${URL_}"]`)).toBeTruthy();
    expect(text).toContain(URL_);
    expect(subject + text).not.toMatch(/Rsvp\.|email\.link/);
    expect(missing).not.toHaveBeenCalled();
  });

  it('is not left in English anywhere', async () => {
    const all = await Promise.all(
      routing.locales.map((lang) =>
        renderRsvpEmailLink(
          { title: 'Episode', lang, url: URL_ },
          'https://app.example.test',
        ),
      ),
    );
    expect(new Set(all.map(({ subject }) => subject)).size).toBe(
      routing.locales.length,
    );
  });

  it('goes to that address in the guest’s language, without click tracking', async () => {
    vi.resetAllMocks();
    vi.stubEnv('EVENTS_EMAIL_FROM', '');
    await sendRsvpEmailLink('episode', {
      to: 'other@example.test',
      token: 'a.b+c',
      title: 'Episode',
      lang: 'pt-br',
    });
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'other@example.test',
        trackClicks: false,
        html: expect.stringContaining(
          '/pt/verify/event-email?event=episode&amp;token=a.b%2Bc',
        ),
      }),
    );
  });

  it('tells the caller when it was not sent', async () => {
    mocks.sendEmail.mockRejectedValue(new Error('refused'));
    await expect(
      sendRsvpEmailLink('episode', {
        to: 'other@example.test',
        token: 't',
        title: 'Episode',
        lang: 'en',
      }),
    ).rejects.toThrow('refused');
  });
});

describe('the settings', () => {
  it.each([
    ['America/New_York', 'America/New_York'],
    ['Not/AZone', null],
    ['', null],
  ])('reads the time zone %j as %j', (sent, zone) => {
    expect(guestTimeZone(new Headers({ 'X-Time-Zone': sent }))).toBe(zone);
  });

  it.each([
    ['', undefined],
    ['events@example.org', { address: 'events@example.org' }],
    [
      'Hypha Events <events@example.org>',
      { address: 'events@example.org', name: 'Hypha Events' },
    ],
  ])('reads the sender %j', (value, sender) => {
    vi.stubEnv('EVENTS_EMAIL_FROM', value);
    expect(eventsSender()).toEqual(sender);
  });

  it('uses the provider’s sender when the setting is wrong, and says so', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('EVENTS_EMAIL_FROM', 'Hypha Events');
    expect(eventsSender()).toBeUndefined();
    expect(log).toHaveBeenCalled();
  });
});
