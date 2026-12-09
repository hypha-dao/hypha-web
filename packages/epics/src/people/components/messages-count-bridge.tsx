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
  return null;
}
