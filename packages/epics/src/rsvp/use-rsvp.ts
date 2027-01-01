'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  MyRsvp,
  PublicRsvpEvent,
  RsvpEmailInput,
} from '@hypha-platform/core/rsvp';
import { finishProfile } from './finish-profile';
import {
  announceRsvp,
  isAttendance,
  RSVP_SET_EVENT,
  type RsvpSetDetail,
} from './page-events';
import type { RsvpApi, RsvpFailure } from './rsvp-api';
import {
  clearDraft,
  isPending,
  readDraft,
  trackingFrom,
  writeDraft,
} from './rsvp-draft';
import {
  EMPTY_VALUES,
  fitAnswers,
  looksLikeEmail,
  overSaved,
  RSVP_CHOICES,
  toggleOption,
  valuesOf,
  type RsvpChoice,
  type RsvpTracking,
  type RsvpValues,
} from './rsvp-values';

/** Sign-in, as the form needs it. Another sign-in screen only has to give this. */
export type RsvpAuth = {
  ready: boolean;
  accountId: string | null;
  email?: string;
  openSignIn: () => void;
  isSignInOpen: boolean;
  signOut: () => Promise<void>;
  getToken: () => Promise<string | null>;
};

export type RsvpNotice = { code: string; seconds?: number };
export type RsvpNameErrors = {
  firstName?: true;
  lastName?: true;
  email?: true;
};

type ProfileNames = { firstName: string; lastName: string };
export type ProfileStep =
  | { status: 'creating' }
  | { status: 'names'; names: ProfileNames }
  | { status: 'failed'; code: string; names: ProfileNames };

/** Where the keyboard goes next. `at` makes each request a new one. */
export type RsvpFocus = { to: 'field' | 'notice' | 'saved'; at: number };

/** How long to wait for a sign-in after its window is gone. */
const CLOSED_GRACE_MS = 1500;
const RETURN_GRACE_MS = 3000;
const SLOW_GRACE_MS = 20_000;

const nameErrors = ({ firstName, lastName }: RsvpValues): RsvpNameErrors => ({
  ...(firstName.trim() ? {} : { firstName: true }),
  ...(lastName.trim() ? {} : { lastName: true }),
});

export function useRsvp({
  event: firstEvent,
  langs,
  auth,
  api,
}: {
  event: PublicRsvpEvent;
  /** The languages asked for, best first. */
  langs: readonly string[];
  auth: RsvpAuth;
  api: RsvpApi;
}) {
  const { slug } = firstEvent;
  const [event, setEvent] = useState(firstEvent);
  const [values, setValues] = useState<RsvpValues>(EMPTY_VALUES);
  const [me, setMe] = useState<MyRsvp | null>(null);
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [askName, setAskName] = useState(false);
  const [busy, setBusy] = useState<'signing-in' | 'saving' | null>(null);
  const [notice, setNotice] = useState<RsvpNotice | null>(null);
  const [errors, setErrors] = useState<RsvpNameErrors>({});
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const [profile, setProfile] = useState<ProfileStep | null>(null);
  const [justCreated, setJustCreated] = useState(false);
  /** The address a link was sent to, known only to the page it was typed in. */
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  const [emailProblem, setEmailProblem] = useState<RsvpNotice | null>(null);
  const [focus, setFocus] = useState<RsvpFocus | null>(null);
  const [restored, setRestored] = useState(false);
  const [tracking, setTracking] = useState<RsvpTracking>({});

  // What the asynchronous steps read: always the latest, not the render they started in.
  const now = useRef({ event, values, me, editing, tracking, auth, api });
  now.current = { event, values, me, editing, tracking, auth, api };
  const touched = useRef(false);
  const chosen = useRef(new Set<RsvpChoice>());
  /** The last account that had this form. Null while signed out from the start. */
  const owner = useRef<string | null>(null);
  /** The answers come from another account, and what `owner` has saved is not known yet. */
  const carried = useRef(false);
  const pending = useRef(false);
  const running = useRef(false);
  /** The form is not the one the restored answers were given to: the guest looks before sending. */
  const formChanged = useRef(false);
  /** Sign-in opens once it is ready, or once the old account is gone. */
  const reopen = useRef(false);
  const signInGrace = useRef(SLOW_GRACE_MS);
  const alive = useRef<AbortController>(new AbortController());
  /** One profile run at a time, and only for the account it started with. */
  const profileRun = useRef<AbortController | null>(null);

  const moveFocus = useCallback(
    (to: RsvpFocus['to']) =>
      setFocus((last) => ({ to, at: (last?.at ?? 0) + 1 })),
    [],
  );
  const fail = useCallback(
    (code: string, seconds?: number) => {
      setNotice({ code, ...(seconds ? { seconds } : {}) });
      moveFocus('notice');
    },
    [moveFocus],
  );

  const runProfile = useCallback(async (names: ProfileNames) => {
    profileRun.current?.abort();
    if (!names.firstName.trim() || !names.lastName.trim()) {
      setProfile({ status: 'names', names });
      return;
    }
    setProfile({ status: 'creating' });
    const run = new AbortController();
    profileRun.current = run;
    const { signal } = run;
    // The API of the account this started with, also if another one signs in meanwhile.
    const { api: calls } = now.current;
    const answer = await finishProfile(calls, names, signal);
    if (signal.aborted) return;
    if (!answer.ok) {
      setProfile(
        answer.error === 'invalid_profile'
          ? { status: 'names', names }
          : { status: 'failed', code: answer.error, names },
      );
      return;
    }
    // This read also ties the RSVP to the new profile.
    const mine = await calls.me();
    if (signal.aborted) return;
    // Not its registration: the guest may have saved a newer one meanwhile.
    setMe(
      (last) =>
        last && {
          ...last,
          hasProfile: true,
          inviteCode: mine.ok ? mine.value.inviteCode : last.inviteCode,
        },
    );
    setProfile(null);
    setJustCreated(true);
  }, []);

  const resumeProfile = useCallback(
    (mine: MyRsvp) => {
      if (mine.hasProfile || !mine.registration) return;
      const { firstName, lastName } = mine.registration;
      void runProfile({ firstName, lastName: lastName ?? '' });
    },
    [runProfile],
  );

  /** The account's own RSVP instead of another's answers, with the choices made since it signed in. */
  const showOwn = useCallback(
    (registration: NonNullable<MyRsvp['registration']>) => {
      carried.current = false;
      const changed = chosen.current.size > 0;
      touched.current = changed;
      const since = new Set(chosen.current);
      const { firstName, lastName, answers } = valuesOf(registration);
      setValues((last) =>
        overSaved(
          registration,
          { ...last, firstName, lastName, answers },
          since,
          true,
        ),
      );
      setEditing(changed);
    },
    [],
  );

  const check = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    const { signal } = alive.current;
    const { accountId: asked } = now.current.auth;
    setChecking(true);
    const mine = await now.current.api.me();
    running.current = false;
    if (signal.aborted) return;
    setChecking(false);
    const { accountId: current } = now.current.auth;
    if (current !== asked) {
      // The new account's own check found this one still running.
      if (current) void checkRef.current();
      return;
    }
    if (!mine.ok) {
      setNotice({ code: 'check_failed' });
      return;
    }
    if (formChanged.current && touched.current) fail('form_changed');
    else setNotice(null);
    formChanged.current = false;
    setMe(mine.value);
    setErrors({});
    const { registration } = mine.value;
    if (!registration) {
      carried.current = false;
      setEditing(false);
    } else if (carried.current) {
      showOwn(registration);
    } else if (!touched.current) {
      touched.current = false;
      chosen.current.clear();
      setEditing(false);
      setValues(valuesOf(registration));
    } else if (!now.current.editing) {
      // Filled in before we knew of the RSVP: shown on top of it, for the guest to save.
      setValues(
        overSaved(registration, now.current.values, chosen.current, false),
      );
      setEditing(true);
    }
    resumeProfile(mine.value);
  }, [fail, resumeProfile, showOwn]);
  const checkRef = useRef(check);
  checkRef.current = check;

  const reloadForm = useCallback(async () => {
    const latest = await now.current.api.event(langs);
    if (alive.current.signal.aborted) return;
    if (!latest.ok) return fail(latest.error);
    // With another text the tick stays only if their saved RSVP has that consent: a tick made
    // here may be for the old text.
    const keepsConsent =
      Boolean(now.current.me?.registration?.participantsConsent) ||
      latest.value.participantsConsent ===
        now.current.event.participantsConsent;
    setEvent(latest.value);
    setValues((last) => ({
      ...last,
      participantsConsent: keepsConsent && last.participantsConsent,
      answers: fitAnswers(latest.value.questions, last.answers),
    }));
    fail('form_changed');
  }, [fail, langs]);

  const showSaveFailure = useCallback(
    async ({ error, issues, retryAfterSeconds }: RsvpFailure) => {
      switch (error) {
        case 'form_changed':
          return reloadForm();
        case 'rsvp_closed':
        case 'event_ended':
          setEvent((last) => ({
            ...last,
            state: error === 'event_ended' ? 'ended' : 'closed',
          }));
          return fail(error);
        case 'name_required':
          setAskName(true);
          setErrors(nameErrors(now.current.values));
          return fail(error);
        case 'invalid_rsvp':
          setInvalid(
            (issues ?? []).flatMap(({ path }) => {
              const [root, key] = path.split('.');
              return root === 'answers' && key ? [key] : [];
            }),
          );
          return fail(error);
        default:
          return fail(error, retryAfterSeconds);
      }
    },
    [fail, reloadForm],
  );

  /** Goes up with each save and each look, so that an older answer can be told apart. */
  const latest = useRef(0);

  /** An answer to a change, without losing a profile that was ready meanwhile. */
  const applyChange = useCallback(
    (value: MyRsvp) =>
      setMe((last) => ({
        ...value,
        hasProfile: value.hasProfile || Boolean(last?.hasProfile),
        inviteCode: value.inviteCode ?? last?.inviteCode ?? null,
      })),
    [],
  );

  /** The guest came back during a save: look once it is done. */
  const lookAfter = useRef(false);

  /** What the link, opened in another tab, did. */
  const look = useCallback(async () => {
    if (running.current) {
      lookAfter.current = true;
      return;
    }
    const { api: calls } = now.current;
    const started = (latest.current += 1);
    const mine = await calls.me();
    // A save or another look since then knows better than this answer.
    if (now.current.api !== calls || latest.current !== started || !mine.ok)
      return;
    applyChange(mine.value);
    // What went wrong with a link does not matter once the address is confirmed.
    if (mine.value.registration?.emailStatus === 'confirmed')
      setEmailProblem(null);
  }, [applyChange]);

  /** One save at a time. `left` tells whether the page or the account it started with is gone. */
  const saving = useCallback(
    async (run: (left: () => boolean) => Promise<void>) => {
      if (running.current) return;
      running.current = true;
      latest.current += 1;
      const { signal } = alive.current;
      const { accountId: started } = now.current.auth;
      const left = () =>
        signal.aborted || now.current.auth.accountId !== started;
      setBusy('saving');
      setNotice(null);
      try {
        await run(left);
      } finally {
        running.current = false;
        if (!signal.aborted) {
          setBusy(null);
          const again = lookAfter.current;
          lookAfter.current = false;
          if (left()) {
            if (now.current.auth.accountId) void checkRef.current();
          } else if (again) void look();
        }
      }
    },
    [look],
  );

  const sendEmailChoice = useCallback(
    async (input: RsvpEmailInput, left: () => boolean) => {
      const { api: calls } = now.current;
      const answer = await calls.setEmail(input);
      if (left()) return;
      if (answer.ok) {
        setEmailProblem(null);
        setLinkSentTo('email' in input ? input.email : null);
        applyChange(answer.value);
        return;
      }
      setEmailProblem({
        code: answer.error,
        ...(answer.retryAfterSeconds
          ? { seconds: answer.retryAfterSeconds }
          : {}),
      });
      // The last address may be gone by now.
      const mine = await calls.me();
      if (!left() && mine.ok) applyChange(mine.value);
    },
    [applyChange],
  );

  const save = useCallback(
    () =>
      saving(async (left) => {
        const { api: calls, values: typed, editing: seen } = now.current;
        const mine = await calls.me();
        if (left()) return;
        if (!mine.ok) return await showSaveFailure(mine);
        const { hasProfile, registration } = mine.value;
        setMe(mine.value);
        if (registration && carried.current) {
          // They had not seen it: nothing is sent until they have.
          showOwn(registration);
          resumeProfile(mine.value);
          return;
        }
        carried.current = false;
        const sent = registration
          ? overSaved(registration, typed, chosen.current, seen)
          : typed;
        if (registration) {
          // If this save fails, the form goes on from here.
          setValues(sent);
          setEditing(true);
        }
        const withName = !hasProfile || askName;
        if (withName && Object.keys(nameErrors(typed)).length > 0) {
          setErrors(nameErrors(typed));
          moveFocus('field');
          return;
        }
        const { event: shown, tracking: from } = now.current;
        const saved = await calls.save({
          formVersion: shown.formVersion,
          ...(withName
            ? {
                firstName: typed.firstName.trim(),
                lastName: typed.lastName.trim(),
              }
            : {}),
          attendance: sent.attendance,
          answers: fitAnswers(shown.questions, sent.answers),
          contactConsent: sent.contactConsent,
          participantsConsent: sent.participantsConsent,
          // Left out, a saved RSVP keeps the address it has.
          ...(!sent.useAccountEmail
            ? { emailChoice: 'other' as const }
            : registration && !chosen.current.has('useAccountEmail')
            ? {}
            : { emailChoice: 'account' as const }),
          lang: shown.lang,
          ...from,
        });
        if (left()) return;
        if (!saved.ok) return await showSaveFailure(saved);
        clearDraft(slug);
        touched.current = false;
        chosen.current.clear();
        setMe(saved.value);
        if (saved.value.registration)
          setValues(valuesOf(saved.value.registration));
        setEditing(false);
        setAskName(false);
        moveFocus('saved');
        resumeProfile(saved.value);
        // The RSVP is safe: what happens to the link is told next to the address.
        setEmailProblem(null);
        setLinkSentTo(null);
        if (!sent.useAccountEmail)
          await sendEmailChoice({ email: sent.email.trim() }, left);
      }),
    [
      askName,
      moveFocus,
      resumeProfile,
      saving,
      sendEmailChoice,
      showOwn,
      showSaveFailure,
      slug,
    ],
  );

  /** One press: the saved RSVP, now also live, without opening the form. */
  const joinLive = useCallback(
    () =>
      saving(async (left) => {
        const answer = await now.current.api.joinLive();
        if (left()) return;
        if (!answer.ok) return showSaveFailure(answer);
        const { value } = answer;
        applyChange(value);
        if (value.registration) setValues(valuesOf(value.registration));
        moveFocus('saved');
      }),
    [applyChange, moveFocus, saving, showSaveFailure],
  );

  const setEmail = useCallback(
    (input: RsvpEmailInput) => saving((left) => sendEmailChoice(input, left)),
    [saving, sendEmailChoice],
  );

  // The link opens in another tab: back here, the page shows what it did.
  const waiting = me?.registration?.emailStatus === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const back = () => {
      if (document.visibilityState === 'visible') void look();
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [look, waiting]);

  // A reload starts here: what the guest had typed, and where they came from.
  useEffect(() => {
    if (alive.current.signal.aborted) alive.current = new AbortController();
    const draft = readDraft(slug);
    const { search } = window.location;
    setTracking({ ...draft.tracking, ...trackingFrom(search) });
    const changed =
      Boolean(draft.values) &&
      draft.formVersion !== now.current.event.formVersion;
    // Its text may be another one now. Once there is an RSVP to edit, the text is fixed.
    const asksAgain = changed && !draft.editing;
    if (draft.values) {
      touched.current = true;
      chosen.current = new Set(draft.chosen ?? []);
      // A box they had unticked stays their choice.
      if (asksAgain && draft.values.participantsConsent)
        chosen.current.delete('participantsConsent');
      owner.current = draft.owner ?? null;
      carried.current = Boolean(draft.carried);
      setValues({
        ...EMPTY_VALUES,
        ...draft.values,
        ...(asksAgain ? { participantsConsent: false } : {}),
        answers: fitAnswers(
          now.current.event.questions,
          draft.values.answers ?? {},
        ),
      });
      setEditing(Boolean(draft.editing));
    }
    if (changed) {
      formChanged.current = true;
      setNotice({ code: 'form_changed' });
    } else if (draft.values && isPending(draft)) {
      pending.current = true;
      signInGrace.current = search.includes('privy_oauth')
        ? SLOW_GRACE_MS
        : RETURN_GRACE_MS;
      setBusy('signing-in');
    }
    setRestored(true);
    return () => {
      alive.current.abort();
      profileRun.current?.abort();
    };
  }, [slug]);

  const keepDraft = useCallback(() => {
    const {
      event: shown,
      values: typed,
      tracking: from,
      editing: changing,
    } = now.current;
    writeDraft(slug, {
      tracking: from,
      ...(touched.current
        ? {
            values: typed,
            formVersion: shown.formVersion,
            editing: changing,
            chosen: [...chosen.current],
            ...(owner.current ? { owner: owner.current } : {}),
            ...(carried.current ? { carried: true } : {}),
          }
        : {}),
      ...(pending.current ? { pendingAt: Date.now() } : {}),
    });
  }, [slug]);

  useEffect(() => {
    if (!restored) return;
    const saved = Boolean(now.current.me?.registration);
    if (touched.current || (!saved && (tracking.ref || tracking.utm)))
      keepDraft();
  }, [restored, values, tracking, editing, keepDraft]);

  const { ready, accountId, isSignInOpen } = auth;
  useEffect(() => {
    if (!restored || !ready) return;
    profileRun.current?.abort();
    setMe(null);
    setProfile(null);
    setJustCreated(false);
    setLinkSentTo(null);
    setEmailProblem(null);
    if (!accountId) {
      // The session ended: there is no account left to check.
      setNotice((last) => (last?.code === 'check_failed' ? null : last));
      if (reopen.current) {
        reopen.current = false;
        now.current.auth.openSignIn();
      }
      return;
    }
    reopen.current = false;
    const sameGuest = !owner.current || owner.current === accountId;
    if (!sameGuest) {
      // The answers may stay, but each account gives its own consent and address.
      carried.current = true;
      chosen.current.clear();
      setEditing(false);
      setValues((last) => ({
        ...last,
        contactConsent: false,
        participantsConsent: false,
        useAccountEmail: true,
        email: '',
      }));
    }
    owner.current = accountId;
    const send = pending.current && sameGuest;
    pending.current = false;
    if (send) {
      keepDraft();
      void save();
    } else {
      setBusy(null);
      void check();
    }
    // Only a change of account starts this, not a new `save`.
  }, [restored, ready, accountId]);

  // The sign-in window was closed, or the guest came back without signing in.
  useEffect(() => {
    if (busy !== 'signing-in' || !ready || accountId) return;
    if (isSignInOpen) {
      signInGrace.current = CLOSED_GRACE_MS;
      return;
    }
    const timer = setTimeout(() => {
      pending.current = false;
      keepDraft();
      setBusy(null);
    }, signInGrace.current);
    return () => clearTimeout(timer);
  }, [busy, ready, accountId, isSignInOpen, keepDraft]);

  const needsName = !me?.hasProfile || askName;
  const registered = Boolean(me?.registration);
  const organiser = Boolean(me?.isOrganiser);
  const view: 'checking' | 'saved' | 'unavailable' | 'form' =
    registered && !editing
      ? 'saved'
      : checking && !touched.current
      ? 'checking'
      : event.state !== 'open' && !registered
      ? 'unavailable'
      : 'form';

  const change = useCallback((next: Partial<RsvpValues>) => {
    touched.current = true;
    for (const key of RSVP_CHOICES) if (key in next) chosen.current.add(key);
    setValues((last) => ({ ...last, ...next }));
    const settled = {
      firstName: Boolean(next.firstName?.trim()),
      lastName: Boolean(next.lastName?.trim()),
      email: 'email' in next || Boolean(next.useAccountEmail),
    };
    setErrors(
      (last) =>
        Object.fromEntries(
          Object.entries(last).filter(
            ([key]) => !settled[key as keyof typeof settled],
          ),
        ) as RsvpNameErrors,
    );
    if (next.answers) setInvalid([]);
  }, []);

  // Also while checking: a choice made on the page then must not be lost.
  const editable = (view === 'form' || view === 'checking') && !busy;
  useEffect(() => {
    const onSet = (sent: Event) => {
      const detail = (sent as CustomEvent<RsvpSetDetail>).detail;
      if (!editable || !detail) return;
      if ('attendance' in detail) {
        if (isAttendance(detail.attendance))
          change({ attendance: detail.attendance });
        return;
      }
      const answers = toggleOption(
        now.current.event.questions,
        now.current.values.answers,
        detail.question,
        detail.option,
      );
      if (answers) change({ answers });
    };
    window.addEventListener(RSVP_SET_EVENT, onSet);
    return () => window.removeEventListener(RSVP_SET_EVENT, onSet);
  }, [change, editable]);

  const picks = useMemo(
    () =>
      Object.fromEntries(
        event.questions.flatMap((question) => {
          if (!('options' in question)) return [];
          const answer = values.answers[question.key];
          const ids = Array.isArray(answer) ? answer : [answer];
          return [
            [
              question.key,
              question.options.filter(({ id }) => ids.includes(id)),
            ],
          ];
        }),
      ),
    [event.questions, values.answers],
  );
  useEffect(() => {
    announceRsvp({
      attendance: values.attendance,
      picks,
      editable,
      registered,
      organiser,
    });
  }, [values.attendance, picks, editable, registered, organiser]);

  const signIn = useCallback(() => {
    keepDraft();
    // Asked before it is ready, the window would never open.
    if (now.current.auth.ready) now.current.auth.openSignIn();
    else reopen.current = true;
  }, [keepDraft]);

  const submit = useCallback(() => {
    if (running.current || busy) return;
    const { values: typed, auth: account } = now.current;
    // A sign-in without an address, such as a wallet, has nothing to use instead.
    const asksEmail =
      !typed.useAccountEmail ||
      (Boolean(account.accountId) &&
        !account.email &&
        // Not known yet: the field is off then, and the saved RSVP asks.
        now.current.me !== null &&
        !now.current.me.registration);
    const missing: RsvpNameErrors = {
      ...(needsName ? nameErrors(typed) : {}),
      ...(asksEmail && !looksLikeEmail(typed.email) ? { email: true } : {}),
    };
    setErrors(missing);
    setInvalid([]);
    setNotice(null);
    if (Object.keys(missing).length > 0) {
      moveFocus('field');
      return;
    }
    if (now.current.auth.accountId) {
      void save();
      return;
    }
    touched.current = true;
    pending.current = true;
    signInGrace.current = SLOW_GRACE_MS;
    setBusy('signing-in');
    signIn();
  }, [busy, moveFocus, needsName, save, signIn]);

  return {
    event,
    values,
    me,
    view,
    busy,
    checking,
    notice,
    errors,
    invalid,
    profile,
    justCreated,
    focus,
    tracking,
    needsName,
    editing,
    /** False until the page can take input: what is typed before that would be lost. */
    started: restored,
    change,
    submit,
    joinLive,
    setEmail: (input: RsvpEmailInput) => void setEmail(input),
    linkSentTo,
    emailProblem,
    /** The guest used the choice of the event emails on this form. */
    emailChosen: chosen.current.has('useAccountEmail'),
    signIn,
    checkAgain: () => void check(),
    /** Leave this account and open sign-in again, with the answers kept. */
    switchAccount: async () => {
      setNotice(null);
      touched.current = true;
      keepDraft();
      if (!now.current.auth.accountId) return signIn();
      reopen.current = true;
      await now.current.auth.signOut();
    },
    signOut: async () => {
      clearDraft(slug);
      touched.current = false;
      chosen.current.clear();
      owner.current = null;
      carried.current = false;
      setNotice(null);
      setErrors({});
      setEditing(false);
      setAskName(false);
      setValues(EMPTY_VALUES);
      await now.current.auth.signOut();
    },
    edit: () => {
      setNotice(null);
      setEditing(true);
    },
    cancelEdit: () => {
      const saved = now.current.me?.registration;
      if (!saved) return;
      clearDraft(slug);
      touched.current = false;
      chosen.current.clear();
      setValues(valuesOf(saved));
      setErrors({});
      setInvalid([]);
      setNotice(null);
      setAskName(false);
      setEditing(false);
      moveFocus('saved');
    },
    finishAccount: (names: ProfileNames) => void runProfile(names),
  };
}

export type RsvpState = ReturnType<typeof useRsvp>;
