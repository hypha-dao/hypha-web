'use client';

import * as React from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useAuthentication } from '@hypha-platform/authentication';
import { shouldReloadAfterSignOut } from '@web/lib/white-label/sign-out';

/**
 * Sign in / sign out of a mapped host, in the Space header's controls (there is
 * no navbar on a host, and the header is always visible, also on a phone).
 * It does not position itself: `WhiteLabelHeaderControls` places it. Its slot
 * has a fixed size (a placeholder of the same size while Privy loads, and one
 * width for both labels), so nothing moves when the state or label changes.
 * An icon on a phone, a text button ("Sign in" / "Sign out") from `md` up; no
 * background, so it interrupts the banner as little as possible; the label is
 * also the accessible name and the tooltip. White with a soft shadow
 * so it reads on any banner image. Goes through the same `useAuthentication`
 * seam as the shared sections. Rendered only on a host with login settings.
 * Sign out stays on the host: the main app's default (redirect to its network
 * page) would leave the Space.
 */
const SLOT_CLASS = 'block size-10 shrink-0 md:w-36';

/**
 * Reloads the page after a sign-out (see `shouldReloadAfterSignOut`), watching
 * the transition, not the click: Privy finishes clearing the session after
 * `logout` returns. Rendered once by the layout, outside the banner, so a
 * banner remount (live logo, image or title) or a second copy of the controls
 * cannot lose or repeat the transition.
 */
export function WhiteLabelSignOutReload() {
  const { isAuthenticated, isLoading } = useAuthentication();
  const wasAuthenticated = React.useRef<boolean | undefined>(undefined);
  React.useEffect(() => {
    const current = isLoading ? undefined : isAuthenticated;
    if (shouldReloadAfterSignOut(wasAuthenticated.current, current)) {
      window.location.reload();
    }
    if (current !== undefined) wasAuthenticated.current = current;
  }, [isAuthenticated, isLoading]);
  return null;
}

export function WhiteLabelAuthControl() {
  const t = useTranslations('Navigation');
  const { isAuthenticated, isLoading, login, logout } = useAuthentication();

  if (isLoading) return <span aria-hidden className={SLOT_CLASS} />;

  const label = isAuthenticated ? t('logout') : t('signIn');
  const Icon = isAuthenticated ? LogOut : LogIn;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        if (isAuthenticated) void logout(false);
        else void login();
      }}
      className="flex size-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full text-white/85 md:w-36 md:px-3 md:text-2 md:font-medium [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.6))] transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <Icon className="size-5 md:hidden" strokeWidth={1.75} aria-hidden />
      <span className="hidden md:inline">{label}</span>
    </button>
  );
}
