'use client';

import { useSyncExternalStore } from 'react';
import type { ProposalDraftSaveState } from './autosave';

/**
 * The save state of the open create form. One create form is open at a time, so one value is
 * enough: the form's autosave writes it and the form header reads it.
 */
let current: ProposalDraftSaveState = 'idle';
const listeners = new Set<() => void>();

export function setProposalDraftSaveStatus(next: ProposalDraftSaveState) {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const read = () => current;
const readOnServer = (): ProposalDraftSaveState => 'idle';

export function useProposalDraftSaveStatus(): ProposalDraftSaveState {
  return useSyncExternalStore(subscribe, read, readOnServer);
}
