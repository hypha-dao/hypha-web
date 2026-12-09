'use client';

import { useEffect, useState } from 'react';
import { peekAuthReturnPath } from '@hypha-platform/authentication';
import { useSpaceEnergy } from '../../treasury/hooks/use-space-energy';
import { spaceSlugFromAuthReturnPath } from './energy-community-onboarding';

/**
 * Whether signup should use the energy-community flow.
 * The space comes from the invite/space return path (and an optional host hint).
 */
export function useEnergyCommunitySignup(spaceSlugHint?: string | null) {
  const [returnSlug, setReturnSlug] = useState<string | null>(null);
  const [returnReady, setReturnReady] = useState(false);

  useEffect(() => {
    setReturnSlug(spaceSlugFromAuthReturnPath(peekAuthReturnPath()));
    setReturnReady(true);
  }, []);

  const spaceSlug =
    (spaceSlugHint?.trim() || returnSlug || '').trim() || undefined;
  const { data, isLoading, error } = useSpaceEnergy(spaceSlug);

  const waitingForReturn = !returnReady && !spaceSlugHint?.trim();
  const waitingForEnergy =
    Boolean(spaceSlug) && isLoading && data == null && !error;
  const enabled = Boolean(spaceSlug) && data?.enabled === true;

  return {
    spaceSlug: spaceSlug ?? null,
    /** True while we still need the energy flag to choose which flow to show. */
    isLoading: waitingForReturn || waitingForEnergy,
    enabled,
  };
}
