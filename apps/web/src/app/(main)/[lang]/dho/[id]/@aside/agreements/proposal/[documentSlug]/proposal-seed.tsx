'use client';

import { useMemo, type ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { usePromiseValue } from '@hypha-platform/epics';
import type { ProposalSeedData } from '@web/lib/proposal-seed';
import { proposalSeedFallback } from '@web/lib/proposal-seed-fallback';

/**
 * Gives the proposal screen what the server already read, as the fallback of
 * the same requests. Each request still runs once the screen is mounted, so a
 * newer answer replaces this one.
 *
 * `initial` is what the server had when it sent the page (the document): it
 * is plain data, so the screen's very first render in the browser has it. No
 * effect has to run first, and nothing is requested before the title and the
 * text can show. `seed` is the whole read (the document and the proposal's
 * on-chain state), applied when it arrives, as before.
 */
export function ProposalSeed({
  initial = null,
  seed,
  children,
}: {
  initial?: ProposalSeedData | null;
  seed: Promise<ProposalSeedData | null> | undefined;
  children: ReactNode;
}) {
  const arrived = usePromiseValue(seed) ?? null;
  const value = useMemo(
    () => ({ fallback: proposalSeedFallback(arrived ?? initial) }),
    [arrived, initial],
  );
  return <SWRConfig value={value}>{children}</SWRConfig>;
}
