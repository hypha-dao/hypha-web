import { describe, expect, it } from 'vitest';

import {
  shouldShowCreateSpaceWalletError,
  walletCreateScope,
} from '../onboarding-wallet-handoff';

const nestedScope = walletCreateScope('space-ai-acme', 'acme');
const rootScope = walletCreateScope('network-ai', null);

describe('shouldShowCreateSpaceWalletError', () => {
  it('shows a failed nested create after the root exists, even with no orchestrator error', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: false,
        attempt: { scope: nestedScope, nestedFailed: true },
        currentScope: nestedScope,
        createdSpaceSlug: 'acme',
        currentSpaceSlugComplete: true,
      }),
    ).toBe(true);
  });

  it('hides a nested failure once the chat or root changes', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: false,
        attempt: { scope: nestedScope, nestedFailed: true },
        currentScope: walletCreateScope('space-ai-other', 'other'),
        createdSpaceSlug: 'other',
        currentSpaceSlugComplete: true,
      }),
    ).toBe(false);
  });

  it('hides the orchestrator error when the attempt rejects after navigating to a fresh context', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        attempt: { scope: nestedScope, nestedFailed: true },
        currentScope: rootScope,
        createdSpaceSlug: null,
        currentSpaceSlugComplete: false,
      }),
    ).toBe(false);
  });

  it('hides a stale root error once the root exists', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        attempt: { scope: rootScope, nestedFailed: false },
        currentScope: nestedScope,
        createdSpaceSlug: 'acme',
        currentSpaceSlugComplete: false,
      }),
    ).toBe(false);
  });

  it('shows a root error before the root exists', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        attempt: { scope: rootScope, nestedFailed: false },
        currentScope: rootScope,
        createdSpaceSlug: null,
        currentSpaceSlugComplete: false,
      }),
    ).toBe(true);
  });

  it('shows nothing when no create was attempted', () => {
    expect(
      shouldShowCreateSpaceWalletError({
        isError: true,
        attempt: null,
        currentScope: rootScope,
        createdSpaceSlug: null,
        currentSpaceSlugComplete: false,
      }),
    ).toBe(false);
  });
});
