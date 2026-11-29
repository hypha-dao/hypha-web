'use client';

import { MemberHomeBanner } from './member-home-banner';

/**
 * Trial mycelium wash shared across member home, space overview, messages,
 * wallet, and network. Same `--subtle` treatment everywhere for consistency.
 *
 * To revert: remove every `<PageMyceliumWash />` call site (and this file).
 * Overview also drops the portal in `space-ops-home.tsx`.
 */
export function PageMyceliumWash({
  underPlate = false,
}: {
  /** Lift the field under sticky space chrome (overview only). */
  underPlate?: boolean;
} = {}) {
  return (
    <MemberHomeBanner
      className={
        underPlate
          ? 'member-home-banner--subtle member-home-banner--under-plate'
          : 'member-home-banner--subtle'
      }
    />
  );
}
