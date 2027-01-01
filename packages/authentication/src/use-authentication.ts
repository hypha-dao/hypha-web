'use client';

import { usePrivy, useWallets } from '@privy-io/react-auth';
import React from 'react';
import { useSetActiveWallet } from '@privy-io/wagmi';
import { useRouter } from 'next/navigation';
import { saveAuthReturnPath } from './auth-return-path';
import {
  clearPendingLoginEntry,
  markPendingLoginEntry,
} from './pending-login-entry';
import { clearOnboardingWalletSessionActive } from './onboarding-wallet-session';
import { findSignInEmail } from './sign-in-email';
import { AnonymousAuthContext, useAnonymousAuthentication } from './anonymous';
import { useLoginSettling } from './login-settle';

function usePrivyAuthentication() {
  const {
    user: privyUser,
    authenticated,
    ready,
    login: privyLogin,
    logout: privyLogout,
    getAccessToken,
    exportWallet,
    isModalOpen,
  } = usePrivy();

  const { wallets } = useWallets();
  const router = useRouter();
  const { setActiveWallet } = useSetActiveWallet();
  const [isLoggingIn, setLoggingIn] = React.useState(false);
  const isLoginSettling = useLoginSettling();
  const previousPrivyUserIdRef = React.useRef<string | undefined>(undefined);

  const smartWallet = React.useMemo(() => {
    return privyUser?.linkedAccounts?.find(
      (account) => account.type === 'smart_wallet',
    );
  }, [privyUser]);

  React.useEffect(() => {
    const activeWallet = wallets.find(
      (wallet) => wallet.address === smartWallet?.address,
    );

    if (activeWallet) {
      setActiveWallet(activeWallet);
    }
  }, [smartWallet?.address, wallets, setActiveWallet]);

  React.useEffect(() => {
    const currentUserId = privyUser?.id;
    const previousUserId = previousPrivyUserIdRef.current;

    if (previousUserId && currentUserId && previousUserId !== currentUserId) {
      clearOnboardingWalletSessionActive();
    }

    previousPrivyUserIdRef.current = currentUserId;
  }, [privyUser?.id]);

  React.useEffect(() => {
    if (ready && !authenticated) {
      clearOnboardingWalletSessionActive();
    }
  }, [authenticated, ready]);

  const openLoginModal = React.useCallback((): void => {
    privyLogin();
  }, [privyLogin]);

  const login = React.useCallback(async (): Promise<void> => {
    if (typeof window !== 'undefined') {
      saveAuthReturnPath(window.location.pathname, window.location.search);
      markPendingLoginEntry();
    }
    openLoginModal();
    setLoggingIn(true);
  }, [openLoginModal]);

  const logout = React.useCallback(
    async (redirect: boolean = true): Promise<void> => {
      clearOnboardingWalletSessionActive();
      clearPendingLoginEntry();
      privyLogout();
      if (redirect) {
        router.push('/network');
      }
      setLoggingIn(false);
    },
    [privyLogout, router],
  );

  const user = React.useMemo(() => {
    if (!authenticated || !privyUser?.id) return null;
    return {
      id: privyUser.id,
      email: findSignInEmail(privyUser.linkedAccounts),
      ...(smartWallet?.address && {
        wallet: { address: smartWallet.address as `0x${string}` },
      }),
    };
  }, [privyUser, authenticated, smartWallet]);

  const isEmbeddedWallet = React.useMemo(() => {
    return !!(smartWallet?.smartWalletType === 'coinbase_smart_wallet');
  }, [smartWallet]);

  const handleExportWallet = React.useCallback(async () => {
    if (!isEmbeddedWallet) throw new Error('Not an embedded wallet');
    await exportWallet();
  }, [exportWallet, isEmbeddedWallet]);

  return {
    /** A visitor can sign in here (always true under the Privy provider). */
    canLogin: true,
    isAuthenticated: authenticated,
    isLoading: !ready,
    isEmbeddedWallet,
    user,
    login,
    openLoginModal,
    logout,
    isLoggingIn,
    setLoggingIn,
    getAccessToken,
    exportWallet: handleExportWallet,
    isModalOpen,
    /**
     * True while a sign-in made in Privy's modal waits for that modal to
     * close. Signed-in work (the token and everything keyed on it) starts
     * once this is false. See `LoginSettleProvider`.
     */
    isLoginSettling,
  };
}

/**
 * Authentication state for the current tree. Under `AnonymousAuthProvider`
 * (the white-label tree, which mounts no Privy) it is always signed out; under
 * `AuthProvider` it is the Privy-backed state.
 *
 * The branch depends on a context set once by a root layout, so it never
 * changes for the lifetime of a mounted tree and the hook order is stable.
 */
export function useAuthentication(): ReturnType<typeof usePrivyAuthentication> {
  const anonymous = React.useContext(AnonymousAuthContext);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return anonymous ? useAnonymousAuthentication() : usePrivyAuthentication();
}
