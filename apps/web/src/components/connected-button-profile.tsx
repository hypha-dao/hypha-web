'use client';

import {
  ConnectedButtonProfile as EpicsConnectedButtonProfile,
  PostLoginController,
} from '@hypha-platform/epics/button-profile';
import {
  useAuthentication,
  resolvePostAuthRedirectPathOrDefault,
} from '@hypha-platform/authentication';
import { useMe } from '@hypha-platform/core/use-me';
import type { ComponentProps } from 'react';

type ConnectedButtonProfileProps = Omit<
  ComponentProps<typeof EpicsConnectedButtonProfile>,
  'useAuthentication' | 'useMe' | 'resolvePostAuthRedirectPathOrDefault'
>;

export function ConnectedButtonProfile(props: ConnectedButtonProfileProps) {
  return (
    <EpicsConnectedButtonProfile
      {...props}
      useAuthentication={useAuthentication}
      useMe={useMe}
      resolvePostAuthRedirectPathOrDefault={
        resolvePostAuthRedirectPathOrDefault
      }
    />
  );
}

type ConnectedPostLoginControllerProps = Omit<
  ComponentProps<typeof PostLoginController>,
  'useAuthentication' | 'useMe' | 'resolvePostAuthRedirectPathOrDefault'
>;

/**
 * The post-login redirect and profile effects, once for the page. The layout
 * shows two `ConnectedButtonProfile` (mobile and desktop header); both pass
 * `runPostLoginEffects={false}` and this runs them instead.
 */
export function ConnectedPostLoginController(
  props: ConnectedPostLoginControllerProps,
) {
  return (
    <PostLoginController
      {...props}
      useAuthentication={useAuthentication}
      useMe={useMe}
      resolvePostAuthRedirectPathOrDefault={
        resolvePostAuthRedirectPathOrDefault
      }
    />
  );
}
