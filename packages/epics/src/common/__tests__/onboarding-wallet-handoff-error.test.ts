import { describe, expect, it } from 'vitest';

import { shouldShowCreateSpaceWalletError } from '../onboarding-wallet-handoff';

describe('shouldShowCreateSpaceWalletError', () => {
  it('shows a failed nested create after the root exists, even with no orchestrator error', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: false,
        nestedError: { message: 'No SpaceCreated event in receipt' },
        createdSpaceSlug: 'acme',
        currentSpaceSlugComplete: true,
      }),
    ).toBe(true);
  });

  it('hides a stale root error once the root exists', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        nestedError: null,
        createdSpaceSlug: 'acme',
        currentSpaceSlugComplete: false,
      }),
    ).toBe(false);
  });

  it('shows a root error before the root exists', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        nestedError: null,
        createdSpaceSlug: null,
        currentSpaceSlugComplete: false,
      }),
    ).toBe(true);
  });
});
