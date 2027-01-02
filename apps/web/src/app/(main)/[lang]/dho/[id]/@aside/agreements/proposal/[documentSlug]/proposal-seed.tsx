'use client';

import { useMemo, type ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { usePromiseValue } from '@hypha-platform/epics';
import type { ProposalSeedData } from '@web/lib/proposal-seed';
import { proposalSeedFallback } from '@web/lib/proposal-seed-fallback';

/**
 * Gives the proposal screen what the server already read, as the fallback of
 * the same requests, when it arrives. Each request still runs once the screen
 * is mounted, so a newer answer replaces this one.
 */
export function ProposalSeed({
  seed,
  children,
}: {
  seed: Promise<ProposalSeedData | null> | undefined;
  children: ReactNode;
}) {
  const arrived = usePromiseValue(seed) ?? null;
  const value = useMemo(
    () => ({ fallback: proposalSeedFallback(arrived) }),
    [arrived],
  );
  return <SWRConfig value={value}>{children}</SWRConfig>;
}
