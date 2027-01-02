'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WagmiProvider } from '@privy-io/wagmi';
import React from 'react';
import { config } from './config';

export const EvmProvider = ({ children }: { children: React.ReactNode }) => {
  // One client for the life of this provider. Created in the render body it
  // was a new client on every render of the root: wagmi lost its whole query
  // cache each time and every chain read and wallet effect started again.
  const [queryClient] = React.useState(() => new QueryClient());
  return (
    // TODO: #590 When we stick with wagmi, we should replace `useSWR` with `reactQuery`
    <QueryClientProvider client={queryClient}>
      <WagmiProvider config={config}>{children}</WagmiProvider>
    </QueryClientProvider>
  );
};
