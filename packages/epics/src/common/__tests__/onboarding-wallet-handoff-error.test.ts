import { describe, expect, it } from 'vitest';

import {
  nestedWalletCreateScope,
  shouldShowCreateSpaceWalletError,
} from '../onboarding-wallet-handoff';

const scope = nestedWalletCreateScope('space-ai-acme', 'acme');

describe('shouldShowCreateSpaceWalletError', () => {
  it('shows a failed nested create after the root exists, even with no orchestrator error', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: false,
        nestedError: { scope },
        currentScope: scope,
        createdSpaceSlug: 'acme',
        currentSpaceSlugComplete: true,
      }),
    ).toBe(true);
  });

  it('hides a nested error once the chat or root changes', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: false,
        nestedError: { scope },
        currentScope: nestedWalletCreateScope('space-ai-other', 'other'),
        createdSpaceSlug: 'other',
        currentSpaceSlugComplete: true,
      }),
    ).toBe(false);
  });

  it('hides a stale root error once the root exists', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        nestedError: null,
        currentScope: scope,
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
        currentScope: nestedWalletCreateScope('network-ai', null),
        createdSpaceSlug: null,
        currentSpaceSlugComplete: false,
      }),
    ).toBe(true);
  });
});
