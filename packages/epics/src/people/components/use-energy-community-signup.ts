'use client';

import { useEffect, useState } from 'react';
import { peekAuthReturnPath } from '@hypha-platform/authentication';
import { useSpaceEnergy } from '../../treasury/hooks/use-space-energy';
import { spaceSlugFromAuthReturnPath } from './energy-community-onboarding';

/**
 * Whether signup should use the energy-community flow.
 *
 * Only when a space is already known (host hint or invite/space return path)
 * do we call the energy API. Otherwise Hypha signup renders immediately —
 * no loading gate and no energy request.
 */
export function useEnergyCommunitySignup(spaceSlugHint?: string | null) {
  const hint = spaceSlugHint?.trim() || undefined;
  const [returnSlug, setReturnSlug] = useState<string | undefined>(hint);

  useEffect(() => {
    if (hint) {
      setReturnSlug(hint);
      return;
    }
    setReturnSlug(
      spaceSlugFromAuthReturnPath(peekAuthReturnPath()) ?? undefined,
    );
  }, [hint]);

  const spaceSlug = hint ?? returnSlug;
  const { data, isLoading, error } = useSpaceEnergy(spaceSlug);

  const waitingForEnergy =
    Boolean(spaceSlug) && isLoading && data == null && !error;

  return {
    spaceSlug: spaceSlug ?? null,
    /** True only while a known space's energy flag is still loading. */
    isLoading: waitingForEnergy,
    enabled: Boolean(spaceSlug) && data?.enabled === true,
  };
}
