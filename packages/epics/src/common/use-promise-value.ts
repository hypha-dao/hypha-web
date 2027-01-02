'use client';

import { useEffect, useState } from 'react';

/**
 * The value of a promise the page's server render handed over, once it has
 * arrived; `undefined` until then, without one, and when it fails. The screen
 * never waits for it: it is a head start on a request the screen makes anyway.
 */
export function usePromiseValue<T>(
  promise: Promise<T> | undefined,
): T | undefined {
  const [settled, setSettled] = useState<{
    promise: Promise<T>;
    value: T;
  } | null>(null);
  useEffect(() => {
    if (!promise) return;
    let current = true;
    promise.then(
      (value) => {
        if (current) setSettled({ promise, value });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [promise]);
  // A value belongs to the promise that gave it, not to the one after it.
  return settled && settled.promise === promise ? settled.value : undefined;
}
