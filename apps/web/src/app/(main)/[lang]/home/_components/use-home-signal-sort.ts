'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  MEMBER_HOME_SIGNAL_SORT_DEFAULT,
  memberHomeSignalSort,
  type MemberHomeSignalSort,
} from '@hypha-platform/core/member-home-feed';

export const HOME_SIGNAL_SORT_KEY = 'hypha.home.signal-sort';

const listeners = new Set<() => void>();
/** Used when the browser gives no session storage. */
let memory: MemberHomeSignalSort | null = null;

function read(): MemberHomeSignalSort {
  try {
    return memberHomeSignalSort(
      window.sessionStorage.getItem(HOME_SIGNAL_SORT_KEY),
    );
  } catch {
    return memory ?? MEMBER_HOME_SIGNAL_SORT_DEFAULT;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

/**
 * How Latest signals is ordered, shared by the Home widget and its SEE ALL
 * page: a choice made on one is the choice on the other. It lasts for the
 * browser tab's session, so a new visit starts on the default again.
 */
export function useHomeSignalSort(): [
  MemberHomeSignalSort,
  (sort: MemberHomeSignalSort) => void,
] {
  const sort = useSyncExternalStore(
    subscribe,
    read,
    () => MEMBER_HOME_SIGNAL_SORT_DEFAULT,
  );
  const setSort = useCallback((next: MemberHomeSignalSort) => {
    memory = next;
    try {
      window.sessionStorage.setItem(HOME_SIGNAL_SORT_KEY, next);
    } catch {
      // Without storage the choice still holds while the page is open.
    }
    for (const listener of listeners) listener();
  }, []);
  return [sort, setSort];
}
