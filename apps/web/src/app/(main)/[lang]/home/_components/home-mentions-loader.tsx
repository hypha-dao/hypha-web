'use client';

import { Component, type ReactNode, useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import type { HomeMentionsState } from '@hypha-platform/epics/home-mentions';
import type { Locale } from '@hypha-platform/i18n';

/** Mentions before the chat session answered: none yet, and nothing to open. */
export const HOME_MENTIONS_LOADING: HomeMentionsState = {
  status: 'loading',
  mentions: [],
  open: () => false,
};

/** Mentions could not be read. Home lists proposals and says so. */
export const HOME_MENTIONS_UNAVAILABLE: HomeMentionsState = {
  status: 'unavailable',
  mentions: [],
  open: () => false,
};

// The reader pulls in the chat SDK, so it loads apart from Home's first paint.
const HomeMentionsBridge = dynamic(
  () => import('@hypha-platform/epics/home-mentions'),
  { ssr: false },
);

/**
 * Keeps a failure of the mentions reader (its chunk, the chat session, a bad
 * event) away from the rest of Home: it renders nothing either way, and on a
 * failure it reports that mentions are unavailable.
 */
class HomeMentionsBoundary extends Component<
  { onFailure: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.warn('[home-mentions] unavailable', error);
    this.props.onFailure();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The viewer's unanswered mentions for Waiting on you, read in the browser
 * from the chat session that is already running. `node` must be rendered
 * once; it shows nothing.
 */
export function useHomeMentions(
  lang: Locale,
  enabled: boolean,
): { mentions: HomeMentionsState; node: ReactNode } {
  const t = useTranslations('HomeFeed');
  const [mentions, setMentions] = useState<HomeMentionsState>(
    HOME_MENTIONS_LOADING,
  );
  const fail = useCallback(() => setMentions(HOME_MENTIONS_UNAVAILABLE), []);
  return {
    mentions,
    node: enabled ? (
      <HomeMentionsBoundary onFailure={fail}>
        <HomeMentionsBridge
          lang={lang}
          directMessageLabel={t('mentionDirectMessage')}
          onChange={setMentions}
        />
      </HomeMentionsBoundary>
    ) : null,
  };
}
