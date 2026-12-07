'use client';

import { useCompassWriteEnabled } from '../../common/action-capabilities';

/**
 * Whether a Compass edit control is offered: the viewer is a member, and the
 * view is not reading only, or the delivery enabled Compass writes (a
 * white-label host with login whose client lists `compass`). The main app
 * never passes `readOnly`, so there it is membership alone, as before. A
 * signed-in member on a host has `canMutate` too: without the capability a
 * reading-only view stays without edit controls.
 */
export function useCompassEditable(
  member: boolean,
  readOnly: boolean,
): boolean {
  const writeEnabled = useCompassWriteEnabled();
  return member && (!readOnly || writeEnabled);
}
