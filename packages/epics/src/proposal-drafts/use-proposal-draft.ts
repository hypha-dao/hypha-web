'use client';

import React from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { mutate } from 'swr';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  proposalDraftFormValues,
  type ProposalDraftRecord,
  type ProposalDraftTypeKey,
} from '@hypha-platform/core/client';
import {
  createProposalDraftAutosave,
  type ProposalDraftAutosave,
} from './autosave';
import {
  draftPayloadFromFormValues,
  hrefWithProposalDraft,
} from './draft-payload';
import { ProposalDraftContext } from './proposal-draft-gate';
import {
  deleteProposalDraftRequest,
  saveProposalDraftRequest,
} from './requests';
import { setProposalDraftSaveStatus } from './save-status';
import { proposalDraftsSwrMatcher } from './use-my-proposal-drafts';

/** The draft this form was opened on, when it is of this proposal type. */
export function useResumedProposalDraft(
  proposalType: ProposalDraftTypeKey,
): ProposalDraftRecord | null {
  const context = React.useContext(ProposalDraftContext);
  const resumed = context?.resumed ?? null;
  return resumed && resumed.proposalType === proposalType ? resumed : null;
}

/**
 * The create form's default values: its own, with the resumed draft's values over them. Read by
 * `useForm` once, when the form mounts; the draft is loaded before that (see the gate).
 *
 * `heldBack` names the draft's values that are not starting values: a form that tells what
 * the person changed by comparing with its starting values puts those back itself, as changes.
 */
export function useProposalDraftDefaults<T>(
  proposalType: ProposalDraftTypeKey,
  defaults: NoInfer<T>,
  heldBack?: readonly string[],
): T {
  const resumed = useResumedProposalDraft(proposalType);
  // `useForm` reads its defaults once, on mount: the first value is the one that counts.
  const first = React.useRef<T | null>(null);
  if (first.current === null) {
    if (resumed) {
      // A copy: the draft itself keeps the values held back here.
      const restored = {
        ...proposalDraftFormValues(proposalType, resumed.payload),
      };
      for (const name of heldBack ?? []) delete restored[name];
      first.current = {
        ...(defaults as Record<string, unknown>),
        ...restored,
      } as T;
    } else {
      first.current = defaults as T;
    }
  }
  return resumed ? first.current : (defaults as T);
}

const PERSON_INPUT_EVENTS = [
  'pointerdown',
  'keydown',
  'input',
  'paste',
  'cut',
  'drop',
] as const;

function replaceDraftInAddress(draftId: number | null) {
  if (typeof window === 'undefined') return;
  const next = hrefWithProposalDraft(window.location.href, draftId);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(null, '', next);
}

/**
 * Keeps the open create form saved as the person's draft, and removes the draft once the
 * proposal is published.
 *
 * - The first change the person makes creates the draft; later changes update it, debounced.
 *   An untouched form gets none: what the form fills in by itself is not a change.
 * - `published` is the form's own "proposal created" signal. The draft is removed then, and
 *   only then: a submission that fails keeps it.
 * - `extra` is state the form holds outside its values that the draft should keep too.
 * - `leftOut` names the form values the draft should not keep: what the form reads from live
 *   data each time it opens, which is not something the person wrote.
 */
export function useProposalDraftAutosave<T extends FieldValues>(
  form: UseFormReturn<T>,
  proposalType: ProposalDraftTypeKey,
  published: boolean,
  extra?: Record<string, unknown>,
  leftOut?: readonly string[],
) {
  const context = React.useContext(ProposalDraftContext);
  const { getAccessToken, user } = useAuthentication();
  const getAccessTokenRef = React.useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;
  const adoptRef = React.useRef(context?.adopt);
  adoptRef.current = context?.adopt;
  const extraRef = React.useRef(extra);
  extraRef.current = extra;
  const leftOutRef = React.useRef(leftOut);
  leftOutRef.current = leftOut;
  const autosaveRef = React.useRef<ProposalDraftAutosave | null>(null);
  // The draft this form made. Kept across a re-run of the effect below, so the form never
  // makes a second one.
  const ownDraftIdRef = React.useRef<number | null>(null);
  // When this form last saved its draft, kept the same way: the next save builds on it.
  const lastSavedAtRef = React.useRef<string | null>(null);

  // Drafts belong to a person: nothing is saved for someone who is not signed in.
  const enabled =
    context !== null && Boolean(context.spaceSlug) && Boolean(user);
  const spaceSlug = context?.spaceSlug ?? '';
  const resumedDraft =
    context?.resumed && context.resumed.proposalType === proposalType
      ? context.resumed
      : null;
  const resumedId = resumedDraft?.id ?? null;
  const resumedUpdatedAtRef = React.useRef<string | null>(null);
  resumedUpdatedAtRef.current = resumedDraft?.updatedAt ?? null;

  const currentPayload = React.useCallback(() => {
    const payload = draftPayloadFromFormValues({
      ...form.getValues(),
      ...(extraRef.current ?? {}),
    });
    for (const name of leftOutRef.current ?? []) delete payload[name];
    return payload;
  }, [form]);

  React.useEffect(() => {
    if (!enabled) return;
    const getToken = () => getAccessTokenRef.current();
    // False once this form is gone: a save that answers after that must not touch the page
    // the person has moved on to.
    let open = true;
    const autosave = createProposalDraftAutosave({
      initialDraftId: ownDraftIdRef.current ?? resumedId,
      initialUpdatedAt: lastSavedAtRef.current ?? resumedUpdatedAtRef.current,
      initialPayload: currentPayload(),
      transport: {
        create: (payload, { keepalive }) =>
          saveProposalDraftRequest({
            spaceSlug,
            proposalType,
            payload,
            getAccessToken: getToken,
            keepalive,
          }),
        update: (draftId, payload, { keepalive, expectedUpdatedAt }) =>
          saveProposalDraftRequest({
            spaceSlug,
            proposalType,
            draftId,
            payload,
            expectedUpdatedAt,
            getAccessToken: getToken,
            keepalive,
          }),
        remove: (draftId, { keepalive }) =>
          deleteProposalDraftRequest({
            spaceSlug,
            draftId,
            getAccessToken: getToken,
            keepalive,
          }),
      },
      onStatus: (status) => {
        if (open) setProposalDraftSaveStatus(status);
      },
      onSaved: (updatedAt) => {
        lastSavedAtRef.current = updatedAt;
      },
      onDraftId: (draftId) => {
        ownDraftIdRef.current = draftId;
        void mutate(proposalDraftsSwrMatcher(spaceSlug));
        if (!open) return;
        if (draftId !== null) adoptRef.current?.(draftId);
        replaceDraftInAddress(draftId);
      },
    });
    autosaveRef.current = autosave;
    const subscription = form.watch(() => {
      autosave.change(currentPayload());
    });
    // The person's own input, as the browser reports it. Heard before the form handles it, so
    // the first one finds the form as it was; the values are read again once it is handled.
    let recheck: ReturnType<typeof setTimeout> | null = null;
    const onInput = (event: Event) => {
      if (!event.isTrusted) return;
      autosave.touch(currentPayload());
      if (recheck !== null) return;
      recheck = setTimeout(() => {
        recheck = null;
        autosave.change(currentPayload());
      }, 0);
    };
    for (const name of PERSON_INPUT_EVENTS) {
      window.addEventListener(name, onInput, true);
    }
    // Closing the tab or reloading does not run the cleanup below: save what is waiting.
    const onLeave = () => {
      if (document.visibilityState === 'visible') return;
      void autosave.flush({ keepalive: true });
    };
    const onPageHide = () => void autosave.flush({ keepalive: true });
    document.addEventListener('visibilitychange', onLeave);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      subscription.unsubscribe();
      for (const name of PERSON_INPUT_EVENTS) {
        window.removeEventListener(name, onInput, true);
      }
      document.removeEventListener('visibilitychange', onLeave);
      window.removeEventListener('pagehide', onPageHide);
      if (recheck !== null) {
        clearTimeout(recheck);
        autosave.change(currentPayload());
      }
      // Leaving the form: what is still waiting is saved now, on a request that outlives it.
      void autosave.flush({ keepalive: true });
      autosave.dispose();
      autosaveRef.current = null;
      open = false;
      setProposalDraftSaveStatus('idle');
    };
  }, [enabled, spaceSlug, proposalType, resumedId, form, currentPayload]);

  // What the draft keeps besides, or instead of, the form's values changed: the same values
  // now make another draft.
  const shapeKey =
    extra || leftOut ? JSON.stringify([extra ?? null, leftOut ?? null]) : '';
  React.useEffect(() => {
    if (!shapeKey) return;
    autosaveRef.current?.change(currentPayload());
  }, [shapeKey, currentPayload]);

  React.useEffect(() => {
    if (!published) return;
    void autosaveRef.current?.consume();
  }, [published]);
}
