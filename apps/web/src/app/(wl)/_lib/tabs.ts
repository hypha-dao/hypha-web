import { cache } from 'react';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getEnableHumanChat } from '@hypha-platform/feature-flags';

import {
  WL_CLIENT_HEADER,
  WL_LANDING_HASH,
  WL_LANDING_HEADER,
  WL_MODE_HEADER,
  WL_TABS_HEADER,
  isTabVisible,
  landingTab,
  readClientTabsHeader,
  sectionHref,
  spaceTabs,
  withoutLoginOnlyTabs,
  type Tab,
  type WhiteLabelLinkContext,
} from '@web/lib/white-label';

import { isLoginHostRequest } from '@web/lib/white-label/require-login';

import { getWhiteLabelSpace } from './space';

/**
 * The tabs this request shows, before the availability filter (energy,
 * signals, pipeline, memory): the client's own `tabs` minus what the Space
 * hides, or the Space's order when the client lists none. One source for the
 * menu (through the link context) and for the 404 of a hidden tab.
 */
export const getSpaceTabs = cache(async (slug: string): Promise<Tab[]> => {
  const requestHeaders = await headers();
  const [space, humanChat] = await Promise.all([
    getWhiteLabelSpace(slug),
    getEnableHumanChat(),
  ]);
  // Tabs that read the visitor's own data (Wallet) exist only on a host with
  // login: a read-only host and the frame never list them, so their menu, the
  // landing and the 404 below agree.
  const tabs = withoutLoginOnlyTabs(
    spaceTabs(
      readClientTabsHeader(requestHeaders.get(WL_TABS_HEADER)),
      space.screenLayout,
    ),
    isLoginHostRequest(requestHeaders),
  );
  // Messages needs human chat: with it off, the tab is not listed, so the
  // menu, the landing and the 404 agree with the chat engine not running.
  return humanChat ? tabs : tabs.filter((tab) => tab !== 'messages');
});

/**
 * Gate of a section's pages (called from the section's layout, so overlays,
 * details and create pages are covered): the bare path goes to the first tab
 * the Space shows when middleware picked another; a section the Space hides is
 * the white-label 404, the same page as a hidden `tabs` entry. A client whose
 * every listed tab is hidden by the Space gets the 404 everywhere (fail closed).
 */
export async function requireTab(
  params: Promise<{ id: string; lang: string }>,
  section: string,
): Promise<void> {
  const { id: slug, lang } = await params;
  const tabs = await getSpaceTabs(slug);
  const requestHeaders = await headers();
  if (requestHeaders.get(WL_LANDING_HEADER) === '1' && tabs.length > 0) {
    const target = landingTab(tabs);
    if (target !== section) {
      const clientId = requestHeaders.get(WL_CLIENT_HEADER);
      const ctx: WhiteLabelLinkContext =
        requestHeaders.get(WL_MODE_HEADER) === 'host'
          ? { mode: 'host', spaceSlug: slug, lang, fullAppOrigin: '' }
          : {
              mode: 'embed',
              spaceSlug: slug,
              lang,
              ...(clientId ? { clientId } : {}),
            };
      // The fragment lets the landing guard fall back when the browser finds
      // this tab is not served (energy, pipeline).
      redirect(`${sectionHref(ctx, target)}#${WL_LANDING_HASH}`);
    }
  }
  if (!isTabVisible(tabs, section)) notFound();
}
