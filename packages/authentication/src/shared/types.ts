export interface AuthUser {
  id: string;
  email?: string;
  name?: string;
  wallet?: {
    address?: `0x${string}`;
  };
}

export interface AuthHook {
  isAuthenticated: boolean;
  isLoading: boolean;
  isEmbeddedWallet: boolean;
  user: AuthUser | null;
  login: () => void;
  /** Opens Privy without marking the nav-button login flow (avoids post-login redirects). */
  openLoginModal: () => void;
  logout: (redirect?: boolean) => void;
  isLoggingIn: boolean;
  setLoggingIn: (value: boolean) => void;
  getAccessToken: () => Promise<string | null>;
  exportWallet: () => Promise<void>;
  isModalOpen: boolean;
  /**
   * True while a sign-in made in Privy's modal waits for that modal to close.
   * Signed-in work starts once this is false. Absent means false.
   */
  isLoginSettling?: boolean;
}

export type UseAuthentication = () => AuthHook;
