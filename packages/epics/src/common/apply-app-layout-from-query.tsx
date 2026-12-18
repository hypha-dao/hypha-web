'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  parseSpaceInviteLayout,
  parseSpaceInviteLocale,
  parseSpaceInviteTheme,
  replacePathLocale,
  SPACE_INVITE_LANG_QUERY,
  SPACE_INVITE_LAYOUT_QUERY,
  SPACE_INVITE_THEME_QUERY,
} from '@hypha-platform/core/space/invite-link';

import {
  INVITE_QUERY_APPLIED_EVENT,
  writeAppLayoutMode,
} from './app-layout-mode';

/**
 * Reads invite defaults from the URL (`layout`, `lang`, `theme`), saves them,
 * then strips those params so a refresh does not keep re-applying them.
 * Language switches the path locale. Invite links use these to land in the
 * inviter's layout, language, and appearance.
 */
export function ApplyAppLayoutFromQuery() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setTheme } = useTheme();
  const appliedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const layout = parseSpaceInviteLayout(
      searchParams.get(SPACE_INVITE_LAYOUT_QUERY),
    );
    const theme = parseSpaceInviteTheme(
      searchParams.get(SPACE_INVITE_THEME_QUERY),
    );
    const lang = parseSpaceInviteLocale(
      searchParams.get(SPACE_INVITE_LANG_QUERY),
    );
    if (!layout && !theme && !lang) {
      appliedKeyRef.current = null;
      return;
    }
    const applyKey = `${pathname}|${layout ?? ''}|${theme ?? ''}|${lang ?? ''}`;
    if (appliedKeyRef.current === applyKey) return;
    appliedKeyRef.current = applyKey;

    if (layout) writeAppLayoutMode(layout);
    if (theme) setTheme(theme);

    const nextLocale =
      lang && !pathname.startsWith(`/${lang}/`) && pathname !== `/${lang}`
        ? lang
        : null;
    const next = new URLSearchParams(searchParams.toString());
    if (layout) next.delete(SPACE_INVITE_LAYOUT_QUERY);
    if (theme) next.delete(SPACE_INVITE_THEME_QUERY);
    if (lang) next.delete(SPACE_INVITE_LANG_QUERY);
    const qs = next.toString();
    // A language change has to navigate. Stripping the other params must not:
    // router.replace suspends the overview and shows its loading mask over a
    // page that has already painted.
    if (nextLocale) {
      const nextPath = replacePathLocale(pathname, nextLocale);
      router.replace(qs ? `${nextPath}?${qs}` : nextPath, { scroll: false });
      window.dispatchEvent(new Event(INVITE_QUERY_APPLIED_EVENT));
      return;
    }
    const href = qs ? `${pathname}?${qs}` : pathname;
    // Null, not `history.state`. Next 16 marks that state with `__NA` and its
    // patched replaceState then skips updating `useSearchParams`. Passing null
    // lets Next copy its own markers and sync the query without a navigation.
    window.history.replaceState(null, '', href);
    window.dispatchEvent(new Event(INVITE_QUERY_APPLIED_EVENT));
  }, [pathname, router, searchParams, setTheme]);

  return null;
}
