'use client';

import { useCallback, useState } from 'react';
import { useLocale } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';

import type { BankVerificationLinkKind } from './types';
import { resolveBankingBasePath } from './banking-endpoints';

type UseRequestVerificationLinkOptions = {
  spaceSlug?: string;
  /** Owner-agnostic base path (e.g. person-scoped). Defaults to the space path. */
  basePath?: string;
};

/**
 * Requests a fresh Bridge hosted link (terms or verification form) on click. Links are single use
 * and never stored, so each click asks again. Pair with `openRequestedKycLink` so the tab is
 * opened before the request (popup blockers).
 */
export function useRequestVerificationLink({
  spaceSlug,
  basePath,
}: UseRequestVerificationLinkOptions) {
  const { getAccessToken } = useAuthentication();
  const lang = useLocale();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const requestVerificationLink = useCallback(
    async (kind: BankVerificationLinkKind): Promise<string> => {
      setIsLoading(true);
      setError(null);

      try {
        const token = await getAccessToken();
        if (!token) {
          throw new Error('Unauthorized');
        }

        const base = resolveBankingBasePath({ spaceSlug, basePath });
        if (!base) {
          throw new Error('Missing banking endpoint');
        }

        const res = await fetch(`${base}/verification-link`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ kind, lang }),
        });

        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(body.error ?? 'Failed to request verification link');
        }

        const { url } = (await res.json()) as { url: string };
        return url;
      } catch (err) {
        const next =
          err instanceof Error
            ? err
            : new Error('Failed to request verification link');
        setError(next);
        throw next;
      } finally {
        setIsLoading(false);
      }
    },
    [getAccessToken, spaceSlug, basePath, lang],
  );

  return { requestVerificationLink, isLoading, error };
}
