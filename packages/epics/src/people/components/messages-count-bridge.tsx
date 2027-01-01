'use client';

import { useEffect } from 'react';

import { useMessagesScreenCount } from './my-connections';

/** Loads the Matrix-backed unread count after the shell, without pulling the SDK into it. */
export function MessagesCountBridge({
  onCount,
}: {
  onCount: (count: number) => void;
}) {
  const count = useMessagesScreenCount();
  useEffect(() => {
    onCount(count);
  }, [count, onCount]);
  // Whoever shows the count keeps the last one reported. When this reader is
  // taken off the page (nobody is signed in), that must not be a count the
  // next member to sign in would see.
  useEffect(() => () => onCount(0), [onCount]);
  return null;
}
