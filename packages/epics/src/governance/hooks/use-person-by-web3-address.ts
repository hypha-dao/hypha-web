'use client';

import React from 'react';
import useSWR from 'swr';
import { Person, fetchJson } from '@hypha-platform/core/client';

type UsePersonByWeb3AddressReturn = {
  person?: Person | null;
  isLoading: boolean;
};

export const usePersonByWeb3Address = (
  address: `0x${string}`,
): UsePersonByWeb3AddressReturn => {
  const endpoint = React.useMemo(
    () => `/api/v1/people/by-web3-address/${address}`,
    [address],
  );

  // The endpoint is public and does not read the caller's token, so we fetch
  // regardless of auth state. This ensures person data (e.g. the delegated
  // voting member) is shown even when the viewer is logged out. The key does
  // not carry the token: with it every person on the page was requested once
  // signed out and once more when the token arrived.
  const { data: person, isLoading } = useSWR(
    address ? [endpoint] : null,
    ([endpoint]) =>
      fetchJson<Person | null>(
        endpoint,
        {
          headers: {
            'Content-Type': 'application/json',
          },
        },
        'person',
      ),
  );

  return { person, isLoading };
};
