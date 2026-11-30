'use client';

import type { ReactNode } from 'react';

/**
 * Previously redirected members away from the spaces listing by persona.
 * Layout is no longer orientation-gated — every persona may open /my-spaces.
 * Kept as a thin pass-through so call sites stay stable until a later cleanup.
 */
export function MemberSpacesScreenGate({
  children,
}: {
  lang: string;
  children: ReactNode;
}) {
  return children;
}
