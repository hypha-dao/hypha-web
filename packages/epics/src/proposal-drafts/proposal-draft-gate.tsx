'use client';

import React, { Suspense } from 'react';
import { useParams, usePathname, useSearchParams } from 'next/navigation';
import { useAuthentication } from '@hypha-platform/authentication';
import type { ProposalDraftRecord } from '@hypha-platform/core/client';
import { clearResubmitProposalSessionStorage } from '../hooks/use-resubmit-proposal-data';
import {
  hrefWithProposalDraft,
  proposalDraftIdFromSearch,
} from './draft-payload';
import { getProposalDraftRequest } from './requests';
import { setResumedProposalDraft } from './resumed-draft';

export type ProposalDraftContextValue = {
  spaceSlug: string;
  /** The draft the form was opened on (`?draft=<id>`), or null for a new form. */
  resumed: ProposalDraftRecord | null;
  /** The open form saved itself as this draft: it is not one to load. */
  adopt(draftId: number): void;
};

/**
 * Present only under `ProposalDraftGate`, which the main app's proposal create routes mount.
 * A create form anywhere else (a white-label delivery) finds none and keeps no draft.
 */
export const ProposalDraftContext =
  React.createContext<ProposalDraftContextValue | null>(null);

type Loaded = { key: string; draft: ProposalDraftRecord | null };

/** A draft that could not be loaded is asked for again this many times, this far apart. */
const LOAD_RETRIES = 2;
const LOAD_RETRY_MS = 1_000;

function Gate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '';
  const searchParams = useSearchParams();
  const { id: spaceSlug } = useParams<{ id: string }>();
  const { getAccessToken, user, isLoading: authLoading } = useAuthentication();
  const draftId = proposalDraftIdFromSearch(searchParams);

  // A visit is one stay on one create route. This gate outlives the form (it sits in the
  // layout the create routes share), so what was loaded or saved during an earlier visit is
  // never used again: coming back to a form loads its draft anew.
  const [visit, setVisit] = React.useState({ pathname, number: 0 });
  if (visit.pathname !== pathname) {
    setVisit({ pathname, number: visit.number + 1 });
  }
  const visitNumber =
    visit.pathname === pathname ? visit.number : visit.number + 1;
  const visitPrefix = `${visitNumber}:${pathname}?`;
  const key = draftId === null ? null : `${visitPrefix}${draftId}`;

  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const adoptedRef = React.useRef(new Set<string>());
  const getAccessTokenRef = React.useRef(getAccessToken);
  getAccessTokenRef.current = getAccessToken;

  const adopted = key !== null && adoptedRef.current.has(key);
  const mustLoad = key !== null && !adopted && loaded?.key !== key;
  const signedIn = Boolean(user);
  // Someone who is not signed in gets the empty form, with the draft still in the address:
  // it is loaded once they sign in.
  const waiting = mustLoad && (authLoading || signedIn);

  React.useEffect(() => {
    if (!mustLoad || key === null || draftId === null) return;
    if (authLoading || !signedIn || !spaceSlug) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const load = (retriesLeft: number) => {
      void getProposalDraftRequest({
        spaceSlug,
        draftId,
        getAccessToken: () => getAccessTokenRef.current(),
      }).then((result) => {
        if (cancelled) return;
        if (result.status === 'unavailable' && retriesLeft > 0) {
          retry = setTimeout(() => load(retriesLeft - 1), LOAD_RETRY_MS);
          return;
        }
        if (result.status === 'found') {
          // A resumed draft is what the form shows: stale resubmit data must not replace it.
          clearResubmitProposalSessionStorage();
        } else if (result.status === 'missing') {
          // Not this person's draft, or gone: open the form empty, without the dead id.
          window.history.replaceState(
            null,
            '',
            hrefWithProposalDraft(window.location.href, null),
          );
        }
        setLoaded({
          key,
          draft: result.status === 'found' ? result.draft : null,
        });
      });
    };
    load(LOAD_RETRIES);
    return () => {
      cancelled = true;
      if (retry !== null) clearTimeout(retry);
    };
  }, [mustLoad, key, draftId, authLoading, signedIn, spaceSlug]);

  // The draft stays the form's source for as long as this visit lasts, also once the address
  // no longer names it (the proposal was published).
  const resumed =
    !mustLoad && loaded && loaded.draft && loaded.key.startsWith(visitPrefix)
      ? loaded.draft
      : null;
  setResumedProposalDraft(resumed);
  React.useEffect(() => () => setResumedProposalDraft(null), []);

  const value = React.useMemo<ProposalDraftContextValue>(
    () => ({
      spaceSlug: spaceSlug ?? '',
      resumed,
      adopt: (id) => {
        adoptedRef.current.add(`${visitPrefix}${id}`);
      },
    }),
    [spaceSlug, resumed, visitPrefix],
  );

  if (waiting) return null;
  return (
    <ProposalDraftContext.Provider value={value}>
      <React.Fragment key={resumed ? `draft-${resumed.id}` : 'new'}>
        {children}
      </React.Fragment>
    </ProposalDraftContext.Provider>
  );
}

/**
 * Wraps the proposal create routes. With `?draft=<id>` in the address it loads that draft (the
 * signed-in person's own; anyone else's is not found) before the form renders, so the form
 * starts from the draft's values. Without it the form renders at once.
 */
export function ProposalDraftGate({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
