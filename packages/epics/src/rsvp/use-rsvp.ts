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
export type RsvpNameErrors = { firstName?: true; lastName?: true };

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
    setNotice(null);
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
  }, [resumeProfile, showOwn]);
  const checkRef = useRef(check);
  checkRef.current = check;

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

  /** One save at a time. `left` tells whether the page or the account it started with is gone. */
  const saving = useCallback(
    async (run: (left: () => boolean) => Promise<void>) => {
      if (running.current) return;
      running.current = true;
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
          if (left() && now.current.auth.accountId) void checkRef.current();
        }
      }
    },
    [],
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
      }),
    [askName, moveFocus, resumeProfile, saving, showOwn, showSaveFailure, slug],
  );

  /** The saved RSVP again, now also live, without opening the form. */
  const joinLive = useCallback(
    () =>
      saving(async (left) => {
        const { api: calls, event: shown, tracking: from } = now.current;
        // The latest one: a consent withdrawn in another tab stays withdrawn.
        const mine = await calls.me();
        if (left()) return;
        if (!mine.ok) return fail(mine.error, mine.retryAfterSeconds);
        const { registration } = mine.value;
        if (registration?.attendance !== 'recording') {
          // Changed in another tab: shown as it is, not saved over.
          setMe(mine.value);
          if (registration) setValues(valuesOf(registration));
          return moveFocus('saved');
        }
        const own: RsvpValues = {
          ...valuesOf(registration),
          attendance: 'both',
        };
        const saved = await calls.save({
          formVersion: shown.formVersion,
          firstName: own.firstName,
          ...(own.lastName ? { lastName: own.lastName } : {}),
          attendance: own.attendance,
          answers: fitAnswers(shown.questions, own.answers),
          contactConsent: own.contactConsent,
          participantsConsent: own.participantsConsent,
          lang: shown.lang,
          ...from,
        });
        if (left()) return;
        if (!saved.ok) {
          if (saved.error === 'form_changed') {
            // The guest sees the new form first, with their answers and this choice in it.
            touched.current = true;
            chosen.current = new Set<RsvpChoice>(['attendance']);
            setValues(own);
            setEditing(true);
            return reloadForm();
          }
          return fail(saved.error, saved.retryAfterSeconds);
        }
        // The profile step may have finished meanwhile.
        setMe((last) => ({
          ...saved.value,
          hasProfile: saved.value.hasProfile || Boolean(last?.hasProfile),
          inviteCode: saved.value.inviteCode ?? last?.inviteCode ?? null,
        }));
        if (saved.value.registration)
          setValues(valuesOf(saved.value.registration));
        moveFocus('saved');
      }),
    [fail, moveFocus, reloadForm, saving],
  );

  // A reload starts here: what the guest had typed, and where they came from.
  useEffect(() => {
    if (alive.current.signal.aborted) alive.current = new AbortController();
    const draft = readDraft(slug);
    const { search } = window.location;
    setTracking({ ...draft.tracking, ...trackingFrom(search) });
    if (draft.values) {
      touched.current = true;
      chosen.current = new Set(draft.chosen ?? []);
      owner.current = draft.owner ?? null;
      carried.current = Boolean(draft.carried);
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
    return () => {
      alive.current.abort();
      profileRun.current?.abort();
    };
  }, [slug]);

  const keepDraft = useCallback(() => {
    const { values: typed, tracking: from, editing: changing } = now.current;
    writeDraft(slug, {
      tracking: from,
      ...(touched.current
        ? {
            values: typed,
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
    if (!accountId) {
      if (reopen.current) {
        reopen.current = false;
        now.current.auth.openSignIn();
      }
      return;
    }
    reopen.current = false;
    const sameGuest = !owner.current || owner.current === accountId;
    if (!sameGuest) {
      // The answers may stay, but each account gives its own consent.
      carried.current = true;
      chosen.current.clear();
      setEditing(false);
      setValues((last) => ({
        ...last,
        contactConsent: false,
        participantsConsent: false,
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
    if (next.firstName?.trim())
      setErrors(({ lastName }) => (lastName ? { lastName } : {}));
    if (next.lastName?.trim())
      setErrors(({ firstName }) => (firstName ? { firstName } : {}));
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
    });
  }, [values.attendance, picks, editable, registered]);

  const signIn = useCallback(() => {
    keepDraft();
    // Asked before it is ready, the window would never open.
    if (now.current.auth.ready) now.current.auth.openSignIn();
    else reopen.current = true;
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
    /** False until the page can take input: what is typed before that would be lost. */
    started: restored,
    change,
    submit,
    joinLive,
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
