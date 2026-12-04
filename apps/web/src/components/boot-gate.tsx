'use client';

import { useLayoutEffect } from 'react';

import { markBootReady } from '@hypha-platform/epics/boot-ready';

/** Reports once this boundary has committed. Used after the page catalog resolves. */
export function BootGate({ id }: { id: string }) {
  useLayoutEffect(() => {
    markBootReady(id);
  }, [id]);
  return null;
}
