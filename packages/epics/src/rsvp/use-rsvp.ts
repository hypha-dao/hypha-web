'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MyRsvp, PublicRsvpEvent } from '@hypha-platform/core/rsvp';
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
  toggleOption,
  valuesOf,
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
export type RsvpNameErrors = { firstName?: true; lastName?: true };

export type ProfileStep =
  | { status: 'creating' }
  | { status: 'names' }
  | { status: 'failed'; code: string };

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
  const [focus, setFocus] = useState<RsvpFocus | null>(null);
  const [restored, setRestored] = useState(false);
  const [tracking, setTracking] = useState<RsvpTracking>({});

  // What the asynchronous steps read: always the latest, not the render they started in.
  const now = useRef({ event, values, me, editing, tracking, auth, api });
  now.current = { event, values, me, editing, tracking, auth, api };
  const touched = useRef(false);
  const pending = useRef(false);
  const running = useRef(false);
  const signInGrace = useRef(SLOW_GRACE_MS);
  const alive = useRef<AbortController>(new AbortController());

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

  const runProfile = useCallback(
    async (names: { firstName: string; lastName: string }) => {
      if (!names.firstName.trim() || !names.lastName.trim()) {
        setProfile({ status: 'names' });
        return;
      }
      setProfile({ status: 'creating' });
      const { signal } = alive.current;
      const answer = await finishProfile(now.current.api, names, signal);
      if (signal.aborted) return;
      if (!answer.ok) {
        setProfile(
          answer.error === 'invalid_profile'
            ? { status: 'names' }
            : { status: 'failed', code: answer.error },
        );
        return;
      }
      // This read also ties the RSVP to the new profile.
      const mine = await now.current.api.me();
      if (signal.aborted) return;
      setMe((last) =>
        mine.ok ? mine.value : last && { ...last, hasProfile: true },
      );
      setProfile(null);
      setJustCreated(true);
    },
    [],
  );

  const resumeProfile = useCallback(
    (mine: MyRsvp) => {
      if (mine.hasProfile || !mine.registration) return;
      const { firstName, lastName } = mine.registration;
      void runProfile({ firstName, lastName: lastName ?? '' });
    },
    [runProfile],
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
    if (now.current.auth.accountId !== asked) return;
    if (!mine.ok) {
      setNotice({ code: 'check_failed' });
      return;
    }
    setNotice(null);
    setMe(mine.value);
    setErrors({});
    if (mine.value.registration && !now.current.editing) {
      touched.current = false;
      setValues(valuesOf(mine.value.registration));
    }
    resumeProfile(mine.value);
  }, [resumeProfile]);

  const reloadForm = useCallback(async () => {
    const latest = await now.current.api.event(langs);
    if (alive.current.signal.aborted) return;
    if (!latest.ok) return fail(latest.error);
    setEvent(latest.value);
    setValues((last) => ({
      ...last,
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

  const save = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    const { signal } = alive.current;
    setBusy('saving');
    setNotice(null);
    try {
      const { api: calls, me: known, values: typed } = now.current;
      const mine = await calls.me();
      if (signal.aborted) return;
      if (!mine.ok) return await showSaveFailure(mine);
      const { hasProfile, registration } = mine.value;
      setMe(mine.value);
      // The guest did not see the earlier RSVP, so what they left empty is not an answer removed.
      const answers =
        known === null && registration
          ? { ...registration.answers, ...typed.answers }
          : typed.answers;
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
        attendance: typed.attendance,
        answers: fitAnswers(shown.questions, answers),
        contactConsent: typed.contactConsent,
        participantsConsent: typed.participantsConsent,
        lang: shown.lang,
        ...from,
      });
      if (signal.aborted) return;
      if (!saved.ok) return await showSaveFailure(saved);
      clearDraft(slug);
      touched.current = false;
      setMe(saved.value);
      if (saved.value.registration)
        setValues(valuesOf(saved.value.registration));
      setEditing(false);
      setAskName(false);
      moveFocus('saved');
      resumeProfile(saved.value);
    } finally {
      running.current = false;
      if (!signal.aborted) setBusy(null);
    }
  }, [askName, moveFocus, resumeProfile, showSaveFailure, slug]);

  // A reload starts here: what the guest had typed, and where they came from.
  useEffect(() => {
    if (alive.current.signal.aborted) alive.current = new AbortController();
    const draft = readDraft(slug);
    const { search } = window.location;
    setTracking({ ...draft.tracking, ...trackingFrom(search) });
    if (draft.values) {
      touched.current = true;
      setValues({
        ...EMPTY_VALUES,
        ...draft.values,
        answers: fitAnswers(
          now.current.event.questions,
          draft.values.answers ?? {},
        ),
      });
      setEditing(Boolean(draft.editing));
    }
    if (draft.values && isPending(draft)) {
      pending.current = true;
      signInGrace.current = search.includes('privy_oauth')
        ? SLOW_GRACE_MS
        : RETURN_GRACE_MS;
      setBusy('signing-in');
    }
    setRestored(true);
    return () => alive.current.abort();
  }, [slug]);

  const keepDraft = useCallback(() => {
    const { values: typed, tracking: from, editing: changing } = now.current;
    writeDraft(slug, {
      tracking: from,
      ...(touched.current ? { values: typed, editing: changing } : {}),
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
    if (!accountId) {
      setMe(null);
      setProfile(null);
      return;
    }
    if (pending.current) {
      pending.current = false;
      keepDraft();
      void save();
    } else {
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
    setValues((last) => ({ ...last, ...next }));
    if (next.firstName?.trim())
      setErrors(({ lastName }) => (lastName ? { lastName } : {}));
    if (next.lastName?.trim())
      setErrors(({ firstName }) => (firstName ? { firstName } : {}));
    if (next.answers) setInvalid([]);
  }, []);

  const editable = view === 'form' && !busy;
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
    });
  }, [values.attendance, picks, editable, registered]);

  const signIn = useCallback(() => {
    keepDraft();
    now.current.auth.openSignIn();
  }, [keepDraft]);

  const submit = useCallback(() => {
    if (running.current || busy) return;
    const missing = needsName ? nameErrors(now.current.values) : {};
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
    change,
    submit,
    signIn,
    checkAgain: () => void check(),
    /** Leave this account and open sign-in again, with the answers kept. */
    switchAccount: async () => {
      setNotice(null);
      setProfile(null);
      setEditing(false);
      touched.current = true;
      await now.current.auth.signOut();
      signIn();
    },
    signOut: async () => {
      clearDraft(slug);
      touched.current = false;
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
      setValues(valuesOf(saved));
      setErrors({});
      setInvalid([]);
      setNotice(null);
      setAskName(false);
      setEditing(false);
      moveFocus('saved');
    },
    finishAccount: (names?: { firstName: string; lastName: string }) => {
      const { registration } = now.current.me ?? {};
      void runProfile(
        names ?? {
          firstName: registration?.firstName ?? '',
          lastName: registration?.lastName ?? '',
        },
      );
    },
  };
}

export type RsvpState = ReturnType<typeof useRsvp>;
