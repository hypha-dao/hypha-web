import {
  parseSpaceInviteLayout,
  parseSpaceInviteLocale,
  parseSpaceInviteTheme,
} from '@hypha-platform/core/space/invite-link';

import { readAppLayoutMode } from '../../common/app-layout-mode';

/**
 * URL choices win until they have been saved and stripped. After that the
 * banner link follows the layout, theme, and language the visitor is using
 * now, so a later change is not overwritten by the frozen server props.
 */
export function invitePresentation({
  layout,
  theme,
  inviteLang,
  lang,
  storedLayout,
  storedTheme,
  storedLocale,
  resolvedTheme,
  liveLayout,
  preferLive = false,
}: {
  layout?: string | null;
  theme?: string | null;
  inviteLang?: string | null;
  lang: string;
  storedLayout?: string | null;
  storedTheme?: string | null;
  storedLocale?: string | null;
  resolvedTheme?: string | null;
  liveLayout?: string | null;
  preferLive?: boolean;
}): { layout: string; theme: string | null; locale: string } {
  const fromUrl = {
    layout: parseSpaceInviteLayout(layout),
    theme: parseSpaceInviteTheme(theme),
    locale: parseSpaceInviteLocale(inviteLang),
  };
  const saved = {
    layout: parseSpaceInviteLayout(storedLayout),
    theme: parseSpaceInviteTheme(storedTheme),
    locale: parseSpaceInviteLocale(storedLocale),
  };
  const current = {
    layout: parseSpaceInviteLayout(liveLayout) ?? readAppLayoutMode(),
    theme: parseSpaceInviteTheme(resolvedTheme),
    locale: lang,
  };
  if (preferLive) {
    return {
      layout: current.layout ?? saved.layout ?? fromUrl.layout ?? 'complete',
      theme: current.theme ?? saved.theme ?? fromUrl.theme ?? null,
      locale: current.locale || saved.locale || fromUrl.locale || lang,
    };
  }
  return {
    layout: fromUrl.layout ?? saved.layout ?? current.layout,
    theme: fromUrl.theme ?? saved.theme ?? current.theme ?? null,
    locale: fromUrl.locale ?? saved.locale ?? current.locale,
  };
}
