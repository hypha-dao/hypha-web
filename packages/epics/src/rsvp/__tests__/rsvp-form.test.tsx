// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MyRsvp, PublicRsvpEvent } from '@hypha-platform/core/rsvp';
import messages from '../../../../i18n/src/messages/en.json';
import {
  RSVP_CHANGE_EVENT,
  setRsvp,
  type RsvpChangeDetail,
} from '../page-events';
import { PROFILE_WAITS } from '../finish-profile';
import type { RsvpAnswer, RsvpApi } from '../rsvp-api';
import { readDraft, writeDraft } from '../rsvp-draft';
import { RsvpForm } from '../rsvp-form';
import type { RsvpAuth } from '../use-rsvp';

const EVENT: PublicRsvpEvent = {
  slug: 'demo',
  title: 'Demo evening',
  startsAt: '2030-01-16T14:00:00.000Z',
  endsAt: '2030-01-16T15:00:00.000Z',
  timeZone: 'Europe/London',
  state: 'open',
  lang: 'en',
  availableLangs: ['en'],
  formVersion: 'v1',
  questions: [
    {
      key: 'topics',
      label: 'Topics',
      type: 'multiple',
      options: [
        { id: 'music', label: 'Music' },
        { id: 'food', label: 'Food' },
      ],
    },
    { key: 'why', label: 'Why', type: 'text', maxLength: 300 },
    { key: 'level', label: 'Level', type: 'scale', min: 0, max: 3 },
  ],
  participantsConsent: 'Share my first name and my topics.',
};

const CALENDAR = {
  googleUrl: 'https://calendar.example.com/add',
  icsPath: '/api/v1/rsvp/demo/calendar/signed',
};
const NOBODY: MyRsvp = {
  hasProfile: false,
  isOrganiser: false,
  registration: null,
  joinUrl: null,
  calendar: null,
  inviteCode: null,
};
const MEMBER: MyRsvp = { ...NOBODY, hasProfile: true };
const saved = (
  over: Partial<MyRsvp> = {},
  registration: Partial<NonNullable<MyRsvp['registration']>> = {},
): MyRsvp => ({
  hasProfile: true,
  isOrganiser: false,
  joinUrl: 'https://meet.example.com/demo',
  calendar: CALENDAR,
  inviteCode: null,
  ...over,
  registration: {
    email: 'guest@example.com',
    emailStatus: 'account',
    firstName: 'Ada',
    lastName: 'Byron',
    attendance: 'live',
    answers: { topics: ['music'] },
    contactConsent: false,
    participantsConsent: true,
    createdAt: '2029-12-01T00:00:00.000Z',
    updatedAt: '2029-12-01T00:00:00.000Z',
    ...registration,
  },
});
const ok = <T,>(value: T): RsvpAnswer<T> => ({ ok: true, value });
const no = (error: string, more = {}) => ({
  ok: false as const,
  error,
  ...more,
});

let api: { [K in keyof RsvpApi]: ReturnType<typeof vi.fn> };
let auth: RsvpAuth;
let change: RsvpChangeDetail;
const onChange = (event: Event) => {
  change = (event as CustomEvent<RsvpChangeDetail>).detail;
};

const form = (event = EVENT, langs = ['en']) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
    <RsvpForm
      event={event}
      langs={langs}
      auth={{ ...auth }}
      api={api as unknown as RsvpApi}
      homeUrl="/en"
      supportUrl="https://example.com/support"
    />
  </NextIntlClientProvider>
);
/** Renders, and lets the first requests answer. */
async function show(event = EVENT, langs = ['en']) {
  const view = render(form(event, langs));
  await act(async () => {});
  return {
    ...view,
    signIn: async () => {
      auth = { ...auth, accountId: 'did:privy:1', isSignInOpen: false };
      view.rerender(form(event, langs));
      await act(async () => {});
    },
  };
}
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const typeNames = () => {
  type('First name', 'Ada');
  type('Last name', 'Byron');
};
const emailField = () =>
  screen.getByLabelText('Email for the event emails') as HTMLInputElement;
const ownEmail = () =>
  screen.getByLabelText('Use my Hypha account email') as HTMLInputElement;
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};

const NOW = new Date('2029-12-20T12:00:00Z');
/** Timers too, for tests that advance them. */
function fakeAllTimers() {
  vi.useRealTimers();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/en/events/demo');
  api = {
    event: vi.fn(),
    me: vi.fn().mockResolvedValue(ok(NOBODY)),
    save: vi.fn().mockResolvedValue(ok(saved())),
    joinLive: vi.fn(),
    setEmail: vi.fn(),
    createProfile: vi.fn().mockResolvedValue(ok({ created: true })),
    exportAll: vi.fn(),
  };
  auth = {
    ready: true,
    accountId: null,
    email: 'guest@example.com',
    openSignIn: vi.fn(),
    isSignInOpen: false,
    signOut: vi.fn().mockResolvedValue(undefined),
    getToken: async () => 'token',
  };
  window.addEventListener(RSVP_CHANGE_EVENT, onChange);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.removeEventListener(RSVP_CHANGE_EVENT, onChange);
});

describe('a guest', () => {
  it('sees unticked consents, and that the sign-in’s email will be used', async () => {
    await show();
    const consents = screen.getAllByRole('checkbox', {
      name: /share my first name|may email me/i,
    });
    expect(consents).toHaveLength(2);
    for (const box of consents)
      expect((box as HTMLInputElement).checked).toBe(false);
    const email = emailField();
    expect([email.disabled, email.value]).toEqual([true, '']);
    expect(ownEmail().checked).toBe(true);
    expect(screen.getByText(/the email you sign in with/)).toBeTruthy();
    expect(api.me).not.toHaveBeenCalled();
  });

  it('sees the exact consent texts, the participants one from the event', async () => {
    const page = await show();
    expect(
      screen.getByRole('checkbox', {
        name: 'Share my first name and my topics.',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('checkbox', {
        name: 'Hypha may email me about future events and news. I can unsubscribe at any time.',
      }),
    ).toBeTruthy();
    page.unmount();
    const { container } = await show({ ...EVENT, participantsConsent: null });
    expect(
      container.querySelectorAll('.rsvp-consents input[type="checkbox"]'),
    ).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: /may email me/ })).toBeTruthy();
  });

  it('cannot type before the page has started', () => {
    // As the server sends it: what is typed then would be lost.
    const html = document.createElement('div');
    html.innerHTML = renderToString(form());
    const first = html.querySelector('input[autocomplete="given-name"]');
    expect(first?.matches(':disabled')).toBe(true);
  });

  it('who presses the button early signs in as soon as sign-in is ready', async () => {
    auth = { ...auth, ready: false };
    const page = await show();
    typeNames();
    await press('Count me in');
    expect(auth.openSignIn).not.toHaveBeenCalled();
    auth = { ...auth, ready: true };
    page.rerender(form());
    expect(auth.openSignIn).toHaveBeenCalledOnce();
    await page.signIn();
    expect(api.save).toHaveBeenCalledOnce();
  });

  it('who was signed in all along is not asked to sign in again', async () => {
    auth = { ...auth, ready: false };
    const page = await show();
    typeNames();
    await press('Count me in');
    auth = { ...auth, ready: true };
    await page.signIn();
    expect(api.save).toHaveBeenCalledOnce();
    expect(auth.openSignIn).not.toHaveBeenCalled();
  });

  it('whose session has ended sees the empty form, without a failed check', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(no('unauthorized'));
    const page = await show();
    expect(screen.getByText(/could not check if you are/)).toBeTruthy();
    auth = { ...auth, accountId: null };
    page.rerender(form());
    await act(async () => {});
    expect(screen.queryByText(/could not check if you are/)).toBeNull();
    expect(screen.getByLabelText('First name')).toBeTruthy();
  });

  it('must give a last name before signing in', async () => {
    await show();
    type('First name', 'Ada');
    await press('Count me in');
    expect(auth.openSignIn).not.toHaveBeenCalled();
    const last = screen.getByLabelText('Last name');
    expect(last.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(last);
    type('Last name', 'Byron');
    expect(last.getAttribute('aria-invalid')).toBeNull();
  });

  it('signs in, is saved, and then gets a profile', async () => {
    window.history.replaceState(
      null,
      '',
      '/en/events/demo?ref=friend&utm_source=mail',
    );
    api.save.mockResolvedValue(ok(saved({ hasProfile: false })));
    const page = await show();
    typeNames();
    fireEvent.click(screen.getByLabelText('Music'));
    type(/^Why/, 'Curious');
    await press('Count me in');
    expect(auth.openSignIn).toHaveBeenCalledOnce();
    expect(api.save).not.toHaveBeenCalled();

    api.me.mockResolvedValueOnce(ok(NOBODY)).mockResolvedValue(ok(saved()));
    await page.signIn();

    expect(api.save).toHaveBeenCalledWith({
      formVersion: 'v1',
      firstName: 'Ada',
      lastName: 'Byron',
      attendance: 'live',
      answers: { topics: ['music'], why: 'Curious' },
      contactConsent: false,
      participantsConsent: false,
      emailChoice: 'account',
      lang: 'en',
      ref: 'friend',
      utm: { source: 'mail' },
    });
    expect(api.createProfile).toHaveBeenCalledWith({
      firstName: 'Ada',
      lastName: 'Byron',
    });
    expect(api.save.mock.invocationCallOrder[0]).toBeLessThan(
      api.createProfile.mock.invocationCallOrder[0]!,
    );
    // Before saving, and once more to tie the RSVP to the new profile.
    expect(api.me).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Your Hypha account is ready.')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Join the event' }).getAttribute('href'),
    ).toBe('https://meet.example.com/demo');
    expect(document.activeElement?.textContent).toBe('You’re in, Ada!');
    expect(readDraft('demo')).toEqual({});
  });

  it('who turns out to be a member keeps the profile name', async () => {
    const page = await show();
    typeNames();
    await press('Count me in');
    api.me.mockResolvedValue(ok(MEMBER));
    await page.signIn();
    const [body] = api.save.mock.calls[0]!;
    expect(body).not.toHaveProperty('firstName');
    expect(body).not.toHaveProperty('lastName');
    expect(api.createProfile).not.toHaveBeenCalled();
  });

  it('who had answered before does not lose what they left empty', async () => {
    const page = await show();
    typeNames();
    type(/^Why/, 'New reason');
    await press('Count me in');
    api.me.mockResolvedValue(ok(saved()));
    await page.signIn();
    expect(api.save.mock.calls[0]![0].answers).toEqual({
      topics: ['music'],
      why: 'New reason',
    });
  });

  it('can close the sign-in window and try again', async () => {
    fakeAllTimers();
    const page = await show();
    typeNames();
    await press('Count me in');
    auth = { ...auth, isSignInOpen: true };
    page.rerender(form());
    auth = { ...auth, isSignInOpen: false };
    page.rerender(form());
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(
      (
        screen.getByRole('button', {
          name: 'Count me in',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(
      (screen.getByLabelText('First name') as HTMLInputElement).value,
    ).toBe('Ada');
    // Signing in later is no longer an order to send the form.
    await page.signIn();
    expect(api.save).not.toHaveBeenCalled();
  });
});

describe('an earlier RSVP the guest did not see', () => {
  const EARLIER = saved(
    {},
    {
      attendance: 'recording',
      contactConsent: true,
      participantsConsent: true,
    },
  );

  it('keeps the attendance and consents left alone', async () => {
    const page = await show();
    typeNames();
    await press('Count me in');
    api.me.mockResolvedValue(ok(EARLIER));
    await page.signIn();
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      attendance: 'recording',
      contactConsent: true,
      participantsConsent: true,
    });
  });

  it('is still there when the first try to save fails', async () => {
    api.save.mockResolvedValueOnce(no('network'));
    const page = await show();
    typeNames();
    type(/^Why/, 'New reason');
    await press('Count me in');
    api.me.mockResolvedValue(ok(EARLIER));
    await page.signIn();
    expect(screen.getByRole('alert').textContent).toMatch(/could not connect/);
    await press('Save changes');
    expect(api.save.mock.calls[1]![0]).toMatchObject({
      attendance: 'recording',
      answers: { topics: ['music'], why: 'New reason' },
      contactConsent: true,
      participantsConsent: true,
    });
  });

  it('opens with the changes made before it was known', async () => {
    let answer: (value: unknown) => void = () => {};
    api.me.mockReturnValueOnce(new Promise((done) => (answer = done)));
    auth = { ...auth, accountId: 'did:privy:1' };
    await show();
    act(() => setRsvp({ attendance: 'both' }));
    await act(async () => answer(ok(EARLIER)));
    expect(change).toMatchObject({ attendance: 'both', registered: true });
    expect((screen.getByLabelText('Music') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });

  it('keeps a consent withdrawn in another tab', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(EARLIER));
    await show();
    await press('Change my answers');
    type(/^Why/, 'Edited');
    api.me.mockResolvedValue(
      ok(saved({}, { contactConsent: false, participantsConsent: true })),
    );
    await press('Save changes');
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      contactConsent: false,
      participantsConsent: true,
      answers: { why: 'Edited' },
    });
  });

  it('takes the ones the guest set, also after a reload', async () => {
    const first = await show();
    typeNames();
    const share = screen.getByLabelText(/share my first name/i);
    fireEvent.click(share);
    fireEvent.click(share);
    fireEvent.click(screen.getByLabelText('Both'));
    await press('Count me in');
    first.unmount();
    api.me.mockResolvedValue(ok(EARLIER));
    auth = { ...auth, accountId: 'did:privy:1' };
    await show();
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      attendance: 'both',
      contactConsent: true,
      participantsConsent: false,
    });
  });
});

describe('a change of account', () => {
  const as = async (
    page: { rerender: (ui: React.ReactElement) => void },
    accountId: string | null,
  ) => {
    auth = { ...auth, accountId };
    page.rerender(form());
    await act(async () => {});
  };

  it('opens sign-in once the old account is gone, and keeps the changes', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved()));
    api.save.mockResolvedValueOnce(no('unauthorized'));
    const page = await show();
    await press('Change my answers');
    type(/^Why/, 'Edited');
    await press('Save changes');
    await press('Sign in again');
    expect(auth.signOut).toHaveBeenCalledOnce();
    expect(auth.openSignIn).not.toHaveBeenCalled();
    await as(page, null);
    expect(auth.openSignIn).toHaveBeenCalledOnce();
    await as(page, 'did:privy:1');
    expect((screen.getByLabelText(/^Why/) as HTMLInputElement).value).toBe(
      'Edited',
    );
    await press('Save changes');
    expect(api.save.mock.calls[1]![0].answers).toMatchObject({ why: 'Edited' });
  });

  it('keeps the answers but not the consents for another account', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved({ hasProfile: false })));
    api.createProfile.mockResolvedValue(no('unauthorized'));
    const page = await show();
    await press('Sign in again');
    await as(page, null);
    // Signing in may reload the page.
    page.unmount();
    api.me.mockResolvedValue(ok(MEMBER));
    auth = { ...auth, accountId: 'did:privy:2' };
    await show();
    expect((screen.getByLabelText('Music') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(
      (screen.getByLabelText(/share my first name/i) as HTMLInputElement)
        .checked,
    ).toBe(false);
    expect(api.save).not.toHaveBeenCalled();
  });

  describe('when another account comes back', () => {
    const consent = () =>
      screen.getByLabelText(/share my first name/i) as HTMLInputElement;
    /** The first account's answers and consents, then the second account. */
    const switchTo = async (second: unknown) => {
      auth = { ...auth, accountId: 'did:privy:1' };
      api.me.mockResolvedValue(
        ok(
          saved(
            { hasProfile: false },
            { contactConsent: true, participantsConsent: true },
          ),
        ),
      );
      api.createProfile.mockResolvedValue(no('unauthorized'));
      const page = await show();
      await press('Sign in again');
      await as(page, null);
      api.me.mockReturnValueOnce(second);
      await as(page, 'did:privy:2');
    };

    it('does not send the first one’s consents when its check fails', async () => {
      await switchTo(Promise.resolve(no('network')));
      expect(consent().checked).toBe(false);
      api.me.mockResolvedValue(ok(MEMBER));
      await press('Count me in');
      expect(api.save.mock.calls[0]![0]).toMatchObject({
        contactConsent: false,
        participantsConsent: false,
      });
    });

    it('keeps a consent given while its check runs', async () => {
      let answer: (value: unknown) => void = () => {};
      await switchTo(new Promise((done) => (answer = done)));
      expect(consent().checked).toBe(false);
      fireEvent.click(consent());
      await act(async () => answer(ok(MEMBER)));
      expect(consent().checked).toBe(true);
    });

    it('opens its own RSVP with a choice made while its check runs', async () => {
      let answer: (value: unknown) => void = () => {};
      await switchTo(new Promise((done) => (answer = done)));
      fireEvent.click(consent());
      api.createProfile.mockReturnValue(new Promise(() => {}));
      const own = { firstName: 'Grace', lastName: 'Hopper', answers: {} };
      await act(async () => answer(ok(saved({ hasProfile: false }, own))));
      expect(consent().checked).toBe(true);
      expect((screen.getByLabelText('Music') as HTMLInputElement).checked).toBe(
        false,
      );
      expect(
        (screen.getByLabelText('First name') as HTMLInputElement).value,
      ).toBe('Grace');
    });

    it('shows its own RSVP before sending anything over it', async () => {
      await switchTo(Promise.resolve(no('network')));
      api.me.mockResolvedValue(ok(saved({}, { firstName: 'Grace' })));
      await press('Count me in');
      expect(api.save).not.toHaveBeenCalled();
      expect(screen.getByText('You’re in, Grace!')).toBeTruthy();
    });
  });

  it('shows another account its own RSVP', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved({ hasProfile: false })));
    api.createProfile.mockResolvedValue(no('unauthorized'));
    const page = await show();
    await press('Sign in again');
    await as(page, null);
    api.me.mockResolvedValue(ok(saved({}, { firstName: 'Grace' })));
    await as(page, 'did:privy:2');
    expect(screen.getByText('You’re in, Grace!')).toBeTruthy();
  });

  it('never gives the first person’s name to the second', async () => {
    fakeAllTimers();
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved({ hasProfile: false })));
    api.createProfile.mockResolvedValue(no('wallet_not_ready'));
    const page = await show();
    expect(api.createProfile).toHaveBeenCalledOnce();
    api.me.mockResolvedValue(ok(NOBODY));
    await as(page, null);
    await as(page, 'did:privy:2');
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    expect(api.createProfile).toHaveBeenCalledOnce();
  });

  it('checks the second account when the first answers late', async () => {
    let answer: (value: unknown) => void = () => {};
    api.me.mockReturnValueOnce(new Promise((done) => (answer = done)));
    auth = { ...auth, accountId: 'did:privy:1' };
    const page = await show();
    await as(page, 'did:privy:2');
    api.me.mockResolvedValue(ok(saved({}, { firstName: 'Grace' })));
    await act(async () => answer(ok(saved())));
    expect(screen.getByText('You’re in, Grace!')).toBeTruthy();
  });
});

describe('a reload', () => {
  it('keeps the answers, and where the guest came from', async () => {
    window.history.replaceState(null, '', '/en/events/demo?ref=friend');
    const first = await show();
    typeNames();
    fireEvent.click(screen.getByLabelText('Food'));
    first.unmount();
    window.history.replaceState(null, '', '/en/events/demo');
    await show();
    expect((screen.getByLabelText('Last name') as HTMLInputElement).value).toBe(
      'Byron',
    );
    expect((screen.getByLabelText('Food') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(readDraft('demo').tracking).toEqual({ ref: 'friend' });
  });

  it('during sign-in sends the RSVP on return', async () => {
    const first = await show();
    typeNames();
    await press('Count me in');
    first.unmount();
    auth = { ...auth, accountId: 'did:privy:1' };
    await show();
    expect(api.save).toHaveBeenCalledOnce();
    expect(api.save.mock.calls[0]![0]).toMatchObject({ firstName: 'Ada' });
  });

  it('long after an unfinished sign-in sends nothing', async () => {
    const first = await show();
    typeNames();
    await press('Count me in');
    first.unmount();
    const draft = readDraft('demo');
    writeDraft('demo', { ...draft, pendingAt: draft.pendingAt! - 3_600_000 });
    auth = { ...auth, accountId: 'did:privy:1' };
    await show();
    expect(api.save).not.toHaveBeenCalled();
  });
});

describe('someone already signed in', () => {
  beforeEach(() => {
    auth = { ...auth, accountId: 'did:privy:1', email: 'guest@example.com' };
  });

  it('is not asked for a name as a member', async () => {
    api.me.mockResolvedValue(ok(MEMBER));
    await show();
    expect(screen.queryByLabelText('First name')).toBeNull();
    await press('Count me in');
    expect(api.save).toHaveBeenCalledOnce();
    expect(auth.openSignIn).not.toHaveBeenCalled();
  });

  it('is told that the RSVP creates their account, unless they have one', async () => {
    const line = 'This also creates your Hypha account.';
    const page = await show();
    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByText(/^Next, you sign in/)).toBeNull();
    page.unmount();
    api.me.mockResolvedValue(ok(MEMBER));
    await show();
    expect(screen.getByRole('button', { name: 'Count me in' })).toBeTruthy();
    expect(screen.queryByText(line)).toBeNull();
    expect(screen.queryByText(/^Next, you sign in/)).toBeNull();
  });

  it('sees their RSVP and can change it, also an answer removed', async () => {
    api.me.mockResolvedValue(ok(saved()));
    await show();
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
    expect(change).toMatchObject({ registered: true, editable: false });
    await press('Change my answers');
    expect((screen.getByLabelText('Music') as HTMLInputElement).checked).toBe(
      true,
    );
    fireEvent.click(screen.getByLabelText('Music'));
    await press('Save changes');
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      answers: {},
      participantsConsent: true,
    });
  });

  it('gets the saved answers back when they cancel', async () => {
    api.me.mockResolvedValue(ok(saved()));
    await show();
    await press('Change my answers');
    fireEvent.click(screen.getByLabelText('Music'));
    await press('Cancel');
    await press('Change my answers');
    expect((screen.getByLabelText('Music') as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it('continues the profile step of an earlier visit', async () => {
    api.me
      .mockResolvedValueOnce(ok(saved({ hasProfile: false })))
      .mockResolvedValue(ok(saved()));
    await show();
    expect(api.createProfile).toHaveBeenCalledWith({
      firstName: 'Ada',
      lastName: 'Byron',
    });
    expect(api.save).not.toHaveBeenCalled();
  });

  it('is asked for the name an earlier RSVP does not have', async () => {
    api.me.mockResolvedValue(
      ok(saved({ hasProfile: false }, { lastName: null })),
    );
    await show();
    expect(api.createProfile).not.toHaveBeenCalled();
    type('Last name', 'Byron');
    await press('Finish my account');
    expect(api.createProfile).toHaveBeenCalledWith({
      firstName: 'Ada',
      lastName: 'Byron',
    });
  });
});

describe('a form that changed', () => {
  const NEW = {
    ...EVENT,
    formVersion: 'v2',
    questions: EVENT.questions.filter(({ key }) => key !== 'why'),
  };

  it('is loaded again with the answers that still fit', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(MEMBER));
    api.save.mockResolvedValueOnce(no('form_changed'));
    api.event.mockResolvedValue(ok(NEW));
    await show();
    fireEvent.click(screen.getByLabelText('Food'));
    type(/^Why/, 'Gone');
    await press('Count me in');
    expect(api.event).toHaveBeenCalledWith(['en']);
    expect(screen.getByRole('alert').textContent).toMatch(/form changed/);
    expect(document.activeElement).toBe(screen.getByRole('alert'));
    // Nothing is sent again without the guest.
    expect(api.save).toHaveBeenCalledOnce();
    await press('Count me in');
    expect(api.save.mock.calls[1]![0]).toMatchObject({
      formVersion: 'v2',
      answers: { topics: ['food'] },
    });
  });

  it('during sign-in is not sent, and asks for the participants consent again', async () => {
    const CONSENTS = [/share my/i, /may email me/i];
    const ticked = () =>
      CONSENTS.map(
        (name) =>
          (screen.getByRole('checkbox', { name }) as HTMLInputElement).checked,
      );
    const first = await show();
    typeNames();
    for (const name of CONSENTS)
      fireEvent.click(screen.getByRole('checkbox', { name }));
    await press('Count me in');
    first.unmount();
    auth = { ...auth, accountId: 'did:privy:1' };
    await show({ ...NEW, participantsConsent: 'Share my email.' });
    expect(api.save).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/form changed/);
    expect(ticked()).toEqual([false, true]);
    await press('Count me in');
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      formVersion: 'v2',
      firstName: 'Ada',
      contactConsent: true,
      participantsConsent: false,
    });
  });

  it.each([
    ['withdrawn', true],
    ['given', false],
  ])(
    'with another consent text, does not send a consent just %s',
    async (_, before) => {
      auth = { ...auth, accountId: 'did:privy:1' };
      api.me.mockResolvedValue(ok(saved({}, { participantsConsent: before })));
      api.save.mockResolvedValueOnce(no('form_changed'));
      api.event.mockResolvedValue(
        ok({ ...NEW, participantsConsent: 'Share my email.' }),
      );
      await show();
      await press('Change my answers');
      fireEvent.click(screen.getByLabelText(/share my first name/i));
      await press('Save changes');
      const box = screen.getByLabelText('Share my email.');
      expect((box as HTMLInputElement).checked).toBe(false);
      await press('Save changes');
      expect(api.save.mock.calls[1]![0]).toMatchObject({
        participantsConsent: false,
      });
    },
  );

  it('keeps an untouched consent of a saved RSVP that comes in another language', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved({}, { participantsConsent: true })));
    api.save.mockResolvedValueOnce(no('form_changed'));
    api.event.mockResolvedValue(
      ok({ ...NEW, lang: 'pt', participantsConsent: 'Partilhar o nome.' }),
    );
    await show();
    await press('Change my answers');
    await press('Save changes');
    const box = screen.getByLabelText('Partilhar o nome.');
    expect((box as HTMLInputElement).checked).toBe(true);
    await press('Save changes');
    expect(api.save.mock.calls[1]![0]).toMatchObject({
      participantsConsent: true,
    });
  });

  it('keeps the consent of a saved RSVP that was being changed', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved()));
    const first = await show();
    await press('Change my answers');
    fireEvent.click(screen.getByLabelText('Food'));
    first.unmount();
    await show(NEW);
    expect(screen.getByRole('alert').textContent).toMatch(/form changed/);
    const box = screen.getByLabelText(/share my first name/i);
    expect((box as HTMLInputElement).checked).toBe(true);
  });

  it.each([
    ['the same', EVENT.participantsConsent, true],
    ['another', 'Share my email.', false],
  ])(
    'loaded again with %s consent text',
    async (_, participantsConsent, kept) => {
      auth = { ...auth, accountId: 'did:privy:1' };
      api.me.mockResolvedValue(ok(MEMBER));
      api.save.mockResolvedValueOnce(no('form_changed'));
      api.event.mockResolvedValue(ok({ ...NEW, participantsConsent }));
      await show();
      fireEvent.click(screen.getByRole('checkbox', { name: /share my/i }));
      await press('Count me in');
      const box = screen.getByRole('checkbox', { name: /share my/i });
      expect((box as HTMLInputElement).checked).toBe(kept);
    },
  );

  it('still lets a guest withdraw a consent after the event closed', async () => {
    const closed = { ...EVENT, state: 'closed' as const };
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved()));
    api.save
      .mockResolvedValueOnce(no('form_changed'))
      .mockResolvedValueOnce(ok(saved({}, { participantsConsent: false })));
    api.event.mockResolvedValue(ok({ ...NEW, state: 'closed' }));
    await show(closed);
    await press('Change my answers');
    fireEvent.click(screen.getByLabelText(/share my first name/i));
    await press('Save changes');
    expect(screen.getByRole('alert').textContent).toMatch(/form changed/);
    await press('Save changes');
    expect(api.save.mock.calls[1]![0]).toMatchObject({
      formVersion: 'v2',
      participantsConsent: false,
    });
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
  });
});

describe('a guest who asked for the recording', () => {
  const SWITCH = 'Want to join live after all? Get the link!';
  const RECORDING = saved(
    {},
    {
      attendance: 'recording',
      answers: { topics: ['music'], why: 'Curious' },
      contactConsent: true,
      participantsConsent: false,
    },
  );
  const LIVE = saved({}, { ...RECORDING.registration, attendance: 'both' });
  const link = () => screen.queryByRole('link', { name: 'Join the event' });
  beforeEach(() => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(RECORDING));
    api.joinLive.mockResolvedValue(ok(LIVE));
  });
  afterEach(() => {
    // Nothing the guest did not change is ever sent again.
    expect(api.save).not.toHaveBeenCalled();
  });

  it.each([
    ['open', true],
    ['closed', true],
    ['open', false],
  ] as const)(
    'gets the link with one press (event %s, profile %s)',
    async (state, hasProfile) => {
      api.me.mockResolvedValue(ok({ ...RECORDING, hasProfile }));
      api.createProfile.mockResolvedValue(no('email_taken'));
      await show({ ...EVENT, state });
      expect(screen.getByText('You asked for the recording.')).toBeTruthy();
      expect(link()).toBeNull();
      await press(SWITCH);
      expect(api.joinLive).toHaveBeenCalledOnce();
      expect(link()?.getAttribute('href')).toBe(
        'https://meet.example.com/demo',
      );
      expect(screen.queryByRole('button', { name: SWITCH })).toBeNull();
      expect(document.activeElement?.textContent).toBe('You’re in, Ada!');
    },
  );

  it('sees what another tab changed meanwhile', async () => {
    api.joinLive.mockResolvedValue(
      ok(saved({}, { attendance: 'live', contactConsent: false })),
    );
    await show();
    await press(SWITCH);
    expect(link()).toBeTruthy();
    expect(screen.queryByText(/you asked for the recording/i)).toBeNull();
    await press('Change my answers');
    const consent = screen.getByRole('checkbox', { name: /may email me/ });
    expect((consent as HTMLInputElement).checked).toBe(false);
  });

  it('keeps a profile that was ready before the answer', async () => {
    api.me.mockResolvedValueOnce(ok({ ...RECORDING, hasProfile: false }));
    let answer: (value: unknown) => void = () => {};
    api.joinLive.mockReturnValue(new Promise((done) => (answer = done)));
    let created: (value: unknown) => void = () => {};
    api.createProfile.mockReturnValue(new Promise((done) => (created = done)));
    await show();
    await press(SWITCH);
    await act(async () => created(ok({ created: true })));
    await act(async () => answer(ok({ ...LIVE, hasProfile: false })));
    expect(link()).toBeTruthy();
    await press('Change my answers');
    expect(
      screen.queryByText('This also creates your Hypha account.'),
    ).toBeNull();
  });

  it('loses the button when the event ended while the page was open', async () => {
    api.joinLive.mockResolvedValue(no('event_ended'));
    await show();
    await press(SWITCH);
    expect(screen.getByRole('alert').textContent).toMatch(/has ended/);
    expect(screen.queryByRole('button', { name: SWITCH })).toBeNull();
    expect(link()).toBeNull();
  });

  it('stays on the saved RSVP when the switch fails, and can try again', async () => {
    api.joinLive.mockResolvedValueOnce(no('network'));
    await show();
    await press(SWITCH);
    expect(screen.getByRole('alert').textContent).toMatch(/could not connect/);
    expect(screen.getByText('You asked for the recording.')).toBeTruthy();
    expect(link()).toBeNull();
    await press(SWITCH);
    expect(link()).toBeTruthy();
  });

  it('has nothing to switch once the event has ended', async () => {
    await show({ ...EVENT, state: 'ended' });
    expect(
      screen.getByRole('button', { name: 'Change my answers' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: SWITCH })).toBeNull();
  });
});

describe('the calendar on the saved RSVP', () => {
  beforeEach(() => {
    auth = { ...auth, accountId: 'did:privy:1' };
  });
  const links = () =>
    within(screen.getByRole('group', { name: 'Add to your calendar:' }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

  it.each(['live', 'recording'] as const)(
    'is there for %s',
    async (attendance) => {
      api.me.mockResolvedValue(ok(saved({}, { attendance })));
      await show();
      expect(links()).toEqual([CALENDAR.googleUrl, CALENDAR.icsPath]);
    },
  );

  it.each([
    ['the event has ended', { ...EVENT, state: 'ended' as const }, CALENDAR],
    ['there is none', EVENT, null],
  ])('is not there when %s', async (_name, event, calendar) => {
    api.me.mockResolvedValue(ok(saved({ calendar })));
    await show(event);
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
    expect(screen.queryByRole('group', { name: /calendar/ })).toBeNull();
  });
});

describe.each(['the form', 'the saved RSVP'])('the time on %s', (where) => {
  const guestIn = (timeZone: string) =>
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...new Intl.DateTimeFormat('en').resolvedOptions(),
      timeZone,
    });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    if (where === 'the form') return;
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved()));
  });

  const shown = () =>
    document
      .querySelector('.rsvp-event time')
      ?.textContent?.replace(/\s/g, ' ');

  it('is the event’s, then the guest’s without repeating the date', async () => {
    guestIn('America/New_York');
    await show();
    expect(shown()).toBe(
      'Event time: Wed, Jan 16, 2030, 2:00 PM GMT+0 (9:00 AM GMT-5)',
    );
  });

  it('has the guest’s date when it is another day there', async () => {
    guestIn('Australia/Sydney');
    await show();
    expect(shown()).toMatch(
      /2:00 PM GMT\+0 \(Thu, Jan 17,? .*1:00 AM GMT\+11\)$/,
    );
  });

  it('is written once when the guest’s clock shows the same', async () => {
    guestIn('Europe/Lisbon');
    await show();
    expect(shown()).toBe('Event time: Wed, Jan 16, 2030, 2:00 PM GMT+0');
  });

  it('is the event’s until the guest’s zone is known', () => {
    const html = renderToString(form());
    expect(html).toMatch(/Event time: [^<]*2:00/);
    expect(html).not.toContain('<i>');
  });
});

describe('an event that takes no more RSVPs', () => {
  it.each([
    ['closed', 'Registration is closed.'],
    ['ended', 'This event has ended.'],
  ] as const)('says so when %s', async (state, text) => {
    await show({ ...EVENT, state });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Count me in' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });

  it('says so when it closed in the meantime', async () => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(MEMBER));
    api.save.mockResolvedValue(no('rsvp_closed'));
    await show();
    await press('Count me in');
    expect(screen.getByRole('alert').textContent).toMatch(/not saved/);
    expect(screen.queryByRole('button', { name: 'Count me in' })).toBeNull();
  });
});

describe('a save that fails', () => {
  beforeEach(() => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(MEMBER));
  });

  it.each([
    ['network', /could not connect/],
    ['internal_error', /went wrong on our side/],
    ['anything_new', /went wrong on our side/],
    ['account_lookup_failed', /could not read your account/],
    ['unauthorized', /session has ended/],
    ['event_not_found', /no longer available/],
  ])('explains %s and keeps the answers', async (error, text) => {
    api.save.mockResolvedValue(no(error));
    await show();
    fireEvent.click(screen.getByLabelText('Food'));
    await press('Count me in');
    expect(screen.getByRole('alert').textContent).toMatch(text);
    expect((screen.getByLabelText('Food') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(readDraft('demo').values?.answers).toEqual({ topics: ['food'] });
  });

  it('takes no changes while it saves', async () => {
    let answer: (value: unknown) => void = () => {};
    api.save.mockReturnValue(new Promise((done) => (answer = done)));
    await show();
    await press('Count me in');
    const box = screen.getByLabelText(/share my first name/i);
    expect(box.matches(':disabled')).toBe(true);
    await act(async () => answer(no('network')));
    expect(box.matches(':disabled')).toBe(false);
  });

  it('says how long to wait', async () => {
    api.save.mockResolvedValue(no('rate_limited', { retryAfterSeconds: 42 }));
    await show();
    await press('Count me in');
    expect(screen.getByRole('alert').textContent).toMatch(/42 seconds/);
  });

  it('points at the answer the API refused', async () => {
    api.save.mockResolvedValue(
      no('invalid_rsvp', { issues: [{ path: 'answers.why', message: 'x' }] }),
    );
    await show();
    await press('Count me in');
    expect(screen.getByLabelText(/^Why/).getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('asks a member without a name for one', async () => {
    api.save.mockResolvedValueOnce(no('name_required'));
    await show();
    await press('Count me in');
    typeNames();
    await press('Count me in');
    expect(api.save.mock.calls[1]![0]).toMatchObject({
      firstName: 'Ada',
      lastName: 'Byron',
    });
  });
});

describe('the profile step', () => {
  beforeEach(() => {
    auth = { ...auth, accountId: 'did:privy:1' };
    api.me.mockResolvedValue(ok(saved({ hasProfile: false })));
  });

  it.each([
    ['wallet_mismatch', /another wallet/, null],
    ['wallet_taken', /another Hypha account/, null],
    ['unauthorized', /session has ended/, 'Sign in again'],
  ])('keeps the RSVP after %s', async (error, text, way) => {
    api.createProfile.mockResolvedValue(no(error));
    await show();
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/place is saved/);
    expect(screen.getByRole('alert').textContent).toMatch(text);
    expect(api.createProfile).toHaveBeenCalledOnce();
    if (way) expect(screen.getByRole('button', { name: way })).toBeTruthy();
    else
      expect(
        screen.getByRole('link', { name: 'Contact support' }),
      ).toBeTruthy();
  });

  it.each([
    ['account', /event emails will come to this address/],
    ['confirmed', /^Your place is saved\. Your account’s email already has/],
    ['waiting', /^Your place is saved\. Your account’s email already has/],
  ] as const)(
    'only explains an email that has a profile already (%s)',
    async (emailStatus, text) => {
      api.me.mockResolvedValue(
        ok(saved({ hasProfile: false }, { emailStatus })),
      );
      api.createProfile.mockResolvedValue(no('email_taken'));
      await show();
      const note = screen.getByText(text);
      expect(note.closest('.rsvp-panel')!.querySelector('button')).toBeNull();
      expect(screen.queryByText(/not finished/)).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('points a sign-in without an email to Hypha, without an alarm', async () => {
    api.createProfile.mockResolvedValue(no('email_required'));
    await show();
    expect(screen.getByText(/also like a Hypha profile/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks again while the wallet is not ready, then stops', async () => {
    fakeAllTimers();
    api.createProfile.mockResolvedValue(no('wallet_not_ready'));
    await show();
    expect(screen.getByText('Finishing your account…')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    expect(api.createProfile).toHaveBeenCalledTimes(PROFILE_WAITS.length + 1);
    expect(screen.getByRole('alert').textContent).toMatch(/longer than usual/);

    api.createProfile.mockResolvedValue(ok({ created: true }));
    api.me.mockResolvedValue(ok(saved()));
    await press('Try again');
    expect(screen.getByText('Your Hypha account is ready.')).toBeTruthy();
  });

  it('stays under 20 calls a minute, also when started again', () => {
    const calls = [0];
    for (const seconds of PROFILE_WAITS) calls.push(calls.at(-1)! + seconds);
    const twice = [...calls, ...calls.map((at) => at + calls.at(-1)!)];
    for (const from of twice)
      expect(
        twice.filter((at) => at >= from && at < from + 60).length,
      ).toBeLessThan(20);
  });

  it('remembers a name typed for it when trying again', async () => {
    api.me.mockResolvedValue(
      ok(saved({ hasProfile: false }, { lastName: null })),
    );
    api.createProfile.mockResolvedValueOnce(
      no('rate_limited', { retryAfterSeconds: 3000 }),
    );
    await show();
    type('Last name', 'Byron');
    await press('Finish my account');
    await press('Try again');
    expect(api.createProfile).toHaveBeenCalledTimes(2);
    expect(api.createProfile).toHaveBeenLastCalledWith({
      firstName: 'Ada',
      lastName: 'Byron',
    });
  });

  it('does not put an older RSVP back on screen', async () => {
    let answer: (value: unknown) => void = () => {};
    api.createProfile.mockReturnValue(new Promise((done) => (answer = done)));
    await show();
    await press('Change my answers');
    fireEvent.click(screen.getByLabelText('Send me the recording'));
    api.save.mockResolvedValue(ok(saved({}, { attendance: 'recording' })));
    await press('Save changes');
    await act(async () => answer(ok({ created: true })));
    expect(screen.getByText('You asked for the recording.')).toBeTruthy();
  });

  it('does not hide a long wait behind a spinner', async () => {
    api.createProfile.mockResolvedValue(
      no('rate_limited', { retryAfterSeconds: 3000 }),
    );
    await show();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('stops when the page is left', async () => {
    fakeAllTimers();
    api.createProfile.mockResolvedValue(no('wallet_not_ready'));
    const page = await show();
    page.unmount();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(api.createProfile).toHaveBeenCalledOnce();
  });
});

describe('the page around the form', () => {
  it('tells the page that the account is an organiser, until it signs out', async () => {
    api.me.mockResolvedValue(ok({ ...MEMBER, isOrganiser: true }));
    const { signIn } = await show();
    expect(change.organiser).toBe(false);
    await signIn();
    expect(change.organiser).toBe(true);
    auth = { ...auth, accountId: null };
    cleanup();
    await show();
    expect(change.organiser).toBe(false);
  });

  it('sets answers, and hears about every change', async () => {
    await show();
    act(() => setRsvp({ question: 'topics', option: 'food' }));
    act(() => setRsvp({ attendance: 'recording' }));
    expect((screen.getByLabelText('Food') as HTMLInputElement).checked).toBe(
      true,
    );
    expect(change).toEqual({
      attendance: 'recording',
      picks: { topics: [{ id: 'food', label: 'Food' }] },
      editable: true,
      registered: false,
      organiser: false,
    });
    fireEvent.click(screen.getByLabelText('Food'));
    expect(change.picks).toEqual({ topics: [] });
  });

  it('can set answers while the account is being checked', async () => {
    let answer: (value: unknown) => void = () => {};
    api.me.mockReturnValue(new Promise((done) => (answer = done)));
    auth = { ...auth, accountId: 'did:privy:1' };
    await show();
    act(() => setRsvp({ attendance: 'recording' }));
    await act(async () => answer(ok(MEMBER)));
    expect(
      (screen.getByLabelText('Send me the recording') as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it('cannot set what the form does not have', async () => {
    await show();
    act(() => setRsvp({ question: 'topics', option: 'nothing' }));
    act(() => setRsvp({ question: 'constructor', option: 'food' }));
    act(() => setRsvp({ attendance: 'maybe' as 'live' }));
    expect(change).toMatchObject({ attendance: 'live', picks: { topics: [] } });
  });
});

describe('languages', () => {
  it('says when the wanted one is missing', async () => {
    await show(EVENT, ['fr', 'pt']);
    expect(
      screen.getByText('This form is only available in English.'),
    ).toBeTruthy();
  });

  it('offers the others, with ref and UTM kept', async () => {
    window.history.replaceState(
      null,
      '',
      '/en/events/demo?ref=friend&utm_source=mail&x=1',
    );
    await show({ ...EVENT, availableLangs: ['en', 'pt'] });
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: 'português' }).getAttribute('href'),
      ).toBe('?lang=pt&ref=friend&utm_source=mail'),
    );
  });
});

describe('where the event emails go', () => {
  const OTHER = 'other@example.com';
  const waiting = (over: Partial<MyRsvp> = {}) =>
    saved(over, { email: null, emailStatus: 'waiting' });
  const none = (over: Partial<MyRsvp> = {}) =>
    saved(over, { email: null, emailStatus: 'none' });
  const signedIn = (email?: string) => {
    auth = { ...auth, accountId: 'did:privy:1', email };
  };

  it('shows the account’s address, and lets a member type another one', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(MEMBER));
    api.save.mockResolvedValue(ok(none()));
    api.setEmail.mockResolvedValue(ok(waiting()));
    await show();
    expect(emailField().value).toBe('guest@example.com');
    fireEvent.click(ownEmail());
    expect(emailField().disabled).toBe(false);
    await press('Count me in');
    expect(emailField().getAttribute('aria-invalid')).toBe('true');
    expect(api.save).not.toHaveBeenCalled();

    type('Email for the event emails', ` ${OTHER} `);
    await press('Count me in');
    // The address goes only to the request that sends the link.
    expect(api.save.mock.calls[0]![0]).toMatchObject({ emailChoice: 'other' });
    expect(JSON.stringify(api.save.mock.calls)).not.toContain(OTHER);
    expect(api.setEmail).toHaveBeenCalledWith({ email: OTHER });
    expect(screen.getByText('Confirm your email')).toBeTruthy();
    expect(screen.getByText(new RegExp(`a link to ${OTHER}`))).toBeTruthy();
    // The place is theirs meanwhile.
    expect(screen.getByRole('link', { name: 'Join the event' })).toBeTruthy();
  });

  it('is kept through sign-in', async () => {
    api.save.mockResolvedValue(ok(none()));
    api.setEmail.mockResolvedValue(ok(waiting()));
    const page = await show();
    typeNames();
    fireEvent.click(ownEmail());
    type('Email for the event emails', OTHER);
    await press('Count me in');
    page.unmount();
    signedIn('guest@example.com');
    await show();
    expect(api.save).toHaveBeenCalledOnce();
    expect(api.setEmail).toHaveBeenCalledWith({ email: OTHER });
  });

  it('asks a wallet sign-in for one, and promises no account', async () => {
    signedIn(undefined);
    await show();
    expect(screen.queryByLabelText('Use my Hypha account email')).toBeNull();
    expect(screen.getByText(/Your account has no email/)).toBeTruthy();
    expect(screen.getByText(/You are signed in\./)).toBeTruthy();
    typeNames();
    await press('Count me in');
    expect(api.save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(emailField());
  });

  it('asks on the saved RSVP when a wallet signed in from the form', async () => {
    api.save.mockResolvedValue(ok(none({ hasProfile: false })));
    api.createProfile.mockResolvedValue(no('email_required'));
    api.setEmail.mockResolvedValue(ok(waiting()));
    const page = await show();
    typeNames();
    await press('Count me in');
    auth = { ...auth, email: undefined };
    await page.signIn();
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
    expect(screen.getByText(/get no event emails/)).toBeTruthy();
    type('Email for the event emails', 'nope');
    await press('Send the link');
    expect(api.setEmail).not.toHaveBeenCalled();
    type('Email for the event emails', OTHER);
    await press('Send the link');
    expect(api.setEmail).toHaveBeenCalledWith({ email: OTHER });
  });

  it('keeps the RSVP on screen when the link was not sent', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(MEMBER));
    api.save.mockResolvedValue(ok(none()));
    api.setEmail.mockResolvedValue(no('email_link_not_sent'));
    await show();
    fireEvent.click(ownEmail());
    type('Email for the event emails', OTHER);
    await act(async () => {
      api.me.mockResolvedValueOnce(ok(MEMBER)).mockResolvedValue(ok(none()));
      fireEvent.click(screen.getByRole('button', { name: 'Count me in' }));
    });
    expect(screen.getByText('You’re in, Ada!')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(
      /could not send the link/,
    );
  });

  it('is a quiet line with a way to change it', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(
      ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
    );
    api.setEmail.mockResolvedValue(ok(saved()));
    await show();
    expect(
      screen.getByText(/Event emails go to other@example\.com/),
    ).toBeTruthy();
    await press('Change');
    await press('Use my account email (guest@example.com)');
    expect(api.setEmail).toHaveBeenCalledWith({ use: 'account' });
    expect(
      screen.getByText(/Event emails go to guest@example\.com/),
    ).toBeTruthy();
  });

  it.each([
    ['live', false],
    ['recording', true],
  ] as const)(
    'tells who needs it for the recording (%s)',
    async (attendance, told) => {
      signedIn('guest@example.com');
      api.me.mockResolvedValue(
        ok(saved({}, { email: null, emailStatus: 'expired', attendance })),
      );
      await show();
      expect(screen.getByText(/link we sent has expired/)).toBeTruthy();
      expect(
        Boolean(screen.queryByText(/need an email to get the recording/)),
      ).toBe(told);
    },
  );

  it('shows the confirmed address when the guest comes back to the page', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(waiting()));
    await show();
    expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();
    api.me.mockResolvedValue(
      ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
    );
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(
      screen.getByText(/Event emails go to other@example\.com/),
    ).toBeTruthy();
  });

  it('ignores an answer from before a change of address', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(waiting()));
    await show();
    let late = (_value: unknown) => {};
    api.me.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    api.setEmail.mockResolvedValue(ok(saved()));
    await press(/^Use my account email/);
    await act(async () => late(ok(waiting())));
    expect(screen.getByText(/Event emails go to/)).toBeTruthy();
  });

  it('ignores the older of two looks at once', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(waiting()));
    await show();
    let late = (_value: unknown) => {};
    api.me
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockResolvedValue(
        ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
      );
    for (let n = 0; n < 2; n += 1)
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await act(async () => late(ok(waiting())));
    expect(
      screen.getByText(/Event emails go to other@example\.com/),
    ).toBeTruthy();
  });

  it('looks again after a save that the guest came back during', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(waiting()));
    await show();
    let answer = (_value: unknown) => {};
    api.setEmail.mockReturnValue(new Promise((done) => (answer = done)));
    await press(/^Use my account email/);
    const before = api.me.mock.calls.length;
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(api.me).toHaveBeenCalledTimes(before);
    api.me.mockResolvedValue(
      ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
    );
    // Read before the link was used.
    await act(async () => answer(ok(waiting())));
    expect(api.me).toHaveBeenCalledTimes(before + 1);
    expect(
      screen.getByText(/Event emails go to other@example\.com/),
    ).toBeTruthy();
  });

  it('drops the problem with a link once the address is confirmed', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(ok(waiting()));
    await show();
    api.setEmail.mockResolvedValue(no('email_link_too_soon'));
    await press(/^Use my account email/);
    expect(screen.getByRole('alert').textContent).toMatch(/wait a minute/);
    api.me.mockResolvedValue(
      ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
    );
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(
      screen.getByText(/Event emails go to other@example\.com/),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is not touched by an edit of the answers', async () => {
    signedIn('guest@example.com');
    api.me.mockResolvedValue(
      ok(saved({}, { email: OTHER, emailStatus: 'confirmed' })),
    );
    await show();
    await press('Change my answers');
    expect(screen.queryByLabelText('Use my Hypha account email')).toBeNull();
    await press('Save changes');
    expect(api.save.mock.calls[0]![0]).not.toHaveProperty('emailChoice');
    expect(api.setEmail).not.toHaveBeenCalled();
  });

  it('goes back to the account’s when the box is ticked again on purpose', async () => {
    api.save.mockResolvedValue(ok(saved()));
    const page = await show();
    typeNames();
    fireEvent.click(ownEmail());
    type('Email for the event emails', OTHER);
    page.unmount();
    // Signed in meanwhile, with an RSVP that has another address.
    signedIn('guest@example.com');
    api.me.mockResolvedValue(
      ok(saved({}, { email: 'b@example.com', emailStatus: 'confirmed' })),
    );
    await show();
    fireEvent.click(ownEmail());
    expect(ownEmail().checked).toBe(true);
    await press('Save changes');
    expect(api.save.mock.calls[0]![0]).toMatchObject({
      emailChoice: 'account',
    });
    expect(api.setEmail).not.toHaveBeenCalled();
  });

  it('never requires a field that is off', async () => {
    signedIn(undefined);
    api.me.mockResolvedValueOnce(no('network')).mockResolvedValue(ok(NOBODY));
    api.save.mockResolvedValue(ok(none()));
    await show();
    expect(emailField().disabled).toBe(true);
    typeNames();
    await press('Count me in');
    expect(api.save).toHaveBeenCalledOnce();
    expect(
      screen.getByText('Where should we send the event emails?'),
    ).toBeTruthy();
  });
});
