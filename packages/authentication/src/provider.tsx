'use client';

import { PrivyProvider } from '@privy-io/react-auth';
import { SmartWalletsProvider } from '@privy-io/react-auth/smart-wallets';

import React from 'react';
import { base } from '@wagmi/core/chains';
import { EvmProvider } from '@hypha-platform/evm';
import { NoSessionCookieContext } from './signed-out-hint';
import { LoginSettleProvider } from './login-settle';

export type PrivyAuthProviderConfig = {
  appId: string;
  /**
   * Privy app-client id. Unset in the main app (the app's default client).
   * A white-label host passes its own client, read per request on the server:
   * its cookie domain and allowed origins are settings of that client.
   */
  clientId?: string;
};

type AuthProviderProps = {
  children: React.ReactNode;
  config: PrivyAuthProviderConfig;
  /**
   * The server found no `privy-` cookie on this request. Together with an
   * empty browser store it means the visitor is signed out, known before
   * Privy has loaded (`useKnownSignedOut`). Leave unset when the server did
   * not look: the tree then waits for Privy as before.
   */
  noSessionCookie?: boolean;
};

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  noSessionCookie = false,
  ...providerProps
}) => {
  return (
    <NoSessionCookieContext.Provider value={noSessionCookie}>
      <PrivyProvider
        config={{ defaultChain: base }}
        appId={providerProps.config.appId}
        clientId={providerProps.config.clientId}
      >
        <LoginSettleProvider>
          <SmartWalletsProvider>
            <EvmProvider>{children}</EvmProvider>
          </SmartWalletsProvider>
        </LoginSettleProvider>
      </PrivyProvider>
    </NoSessionCookieContext.Provider>
  );
};
