'use client';

import {
  Component,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from 'react';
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

/** True when a report carries nothing Home does not already show. */
export function sameHomeMentions(
  left: HomeMentionsState,
  right: HomeMentionsState,
): boolean {
  return (
    left.status === right.status &&
    left.open === right.open &&
    left.mentions.length === right.mentions.length &&
    left.mentions.every((mention, index) => {
      const other = right.mentions[index];
      return (
        other != null &&
        other.id === mention.id &&
        other.roomId === mention.roomId &&
        other.senderName === mention.senderName &&
        other.text === mention.text &&
        other.timestamp === mention.timestamp &&
        other.spaceSlug === mention.spaceSlug &&
        other.spaceTitle === mention.spaceTitle &&
        other.spaceLogo?.logoUrl === mention.spaceLogo?.logoUrl &&
        other.roomTitle === mention.roomTitle
      );
    })
  );
}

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
  // Home renders on every new state, and the reader renders with Home. A
  // report that repeats the last one is dropped here, so the two can never
  // keep each other rendering.
  const report = useCallback(
    (next: HomeMentionsState) =>
      setMentions((current) =>
        sameHomeMentions(current, next) ? current : next,
      ),
    [],
  );
  // What was read is the signed-in member's. With the reader off (a sign-out
  // has started, or the Home of the member now signed in has not arrived) none
  // of it is kept, so the next member's Home never starts from it.
  useEffect(() => {
    if (!enabled) setMentions(HOME_MENTIONS_LOADING);
  }, [enabled]);
  return {
    mentions: enabled ? mentions : HOME_MENTIONS_LOADING,
    node: enabled ? (
      <HomeMentionsBoundary onFailure={fail}>
        <HomeMentionsBridge
          lang={lang}
          directMessageLabel={t('mentionDirectMessage')}
          unknownMemberLabel={t('mentionUnknownSender')}
          onChange={report}
        />
      </HomeMentionsBoundary>
    ) : null,
  };
}
