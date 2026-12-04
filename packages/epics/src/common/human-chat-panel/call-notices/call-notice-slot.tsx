'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@hypha-platform/ui-utils';
import { callNoticeRules, callNoticeSignature } from './call-notice-queue';
import { CallNoticeCard, type CallNoticeDensity } from './call-notice-card';
import type { CallNoticeQueueView } from './use-call-notice-queue';

/**
 * How wide the card is, relative to the window (inline: the numbers must not depend on generated
 * classes). Small windows and phones leave a margin so the card never reaches the side drawer;
 * the large views keep it a compact strip, not a full-width bar.
 */
const NOTICE_WIDTH: Record<CallNoticeDensity, CSSProperties> = {
  default: { width: '88%' },
  large: { width: '56%', minWidth: 420, maxWidth: 720 },
  phone: { width: '92%' },
  pip: { width: '92%' },
};

function isEditable(element: Element | null): boolean {
  if (!element) return false;
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * #2862: the one notice slot under the call header (D1), fed by `useCallNoticeQueue`.
 *
 * - Screen readers (D17): two live regions stay mounted, so every notice is heard once, when it
 *   appears or changes state: information, success and recording politely (`role="status"`),
 *   warnings and errors assertively (`role="alert"`). The card itself is a labelled group.
 * - Focus (D17): only an error with an action takes the focus, on its action button, and not
 *   while the person is typing in a field. Closing a notice that had the focus gives it back to
 *   where it was, when that element is still there.
 * - Motion (D9): the card slides down 0.2 s when it appears and a new state crossfades in place;
 *   reduced motion shows both at once.
 * - Independent of the auto-hiding controls (D10): the caller keeps it visible when the chrome
 *   fades, and reads `view.holdsControls` to bring the controls back for an action error.
 */
export function CallNoticeSlot({
  view,
  density = 'default',
  className,
}: {
  view: CallNoticeQueueView;
  density?: CallNoticeDensity;
  className?: string;
}) {
  const { notice, waitingCount, dismiss, skip } = view;
  const actionRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const [announcement, setAnnouncement] = useState<{
    key: string;
    kind: 'status' | 'alert';
    text: string;
  } | null>(null);

  const stateKey = notice
    ? `${notice.id}\u0000${callNoticeSignature(notice)}`
    : null;
  const holdsControls = notice ? callNoticeRules(notice).holdsControls : false;

  useEffect(() => {
    if (!notice || stateKey == null) {
      // Empty slot: forget the last text, so the same notice coming back is announced again.
      setAnnouncement(null);
      return;
    }
    setAnnouncement((previous) =>
      previous?.key === stateKey
        ? previous
        : {
            key: stateKey,
            kind: callNoticeRules(notice).announce,
            text: [notice.title, notice.detail].filter(Boolean).join('. '),
          },
    );
    // Keyed on the state only: a re-render with fresh callbacks is not a new announcement.
  }, [stateKey]);

  const noticeId = notice?.id ?? null;
  const busy = notice?.action?.busy ?? false;
  const focusTriedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!holdsControls || noticeId == null) {
      focusTriedRef.current = null;
      // The action error left without being closed (withdrawn, replaced): focus fell to the
      // page, so give it back to where it was, and forget the target.
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      const active = document.activeElement;
      if (
        target &&
        target.isConnected &&
        (active == null || active === document.body)
      ) {
        target.focus();
      }
      return;
    }
    // A busy button is disabled and cannot take the focus: try again when it is not.
    if (busy || focusTriedRef.current === noticeId) return;
    focusTriedRef.current = noticeId;
    const active = document.activeElement;
    if (isEditable(active)) return;
    // Keep the saved target when focus fell to the page because the previous card went away
    // (one action error handing over to the next).
    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      !cardRef.current?.contains(active)
    ) {
      returnFocusRef.current = active;
    }
    actionRef.current?.focus();
  }, [holdsControls, noticeId, busy]);

  const close = (id: string) => {
    const hadFocus = cardRef.current?.contains(document.activeElement) ?? false;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    dismiss(id);
    if (hadFocus && target && target.isConnected) target.focus();
  };

  return (
    <div
      data-call-notice-slot=""
      className={cn(
        'pointer-events-none flex flex-col items-center',
        className,
      )}
      /** Padding only around a card: an empty slot (live regions only) takes no room. */
      style={
        notice
          ? density === 'pip'
            ? { padding: '4px 6px 0' }
            : {
                paddingTop: 8,
                paddingInline:
                  'max(8px, env(safe-area-inset-left)) max(8px, env(safe-area-inset-right))',
              }
          : undefined
      }
    >
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-call-notice-announce="status"
      >
        {announcement?.kind === 'status' ? (
          <span key={announcement.key}>{announcement.text}</span>
        ) : null}
      </div>
      <div
        role="alert"
        aria-atomic="true"
        className="sr-only"
        data-call-notice-announce="alert"
      >
        {announcement?.kind === 'alert' ? (
          <span key={announcement.key}>{announcement.text}</span>
        ) : null}
      </div>
      {notice ? (
        <div
          key={notice.id}
          ref={cardRef}
          className="flex motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-[8px] motion-safe:duration-200"
          style={NOTICE_WIDTH[density]}
        >
          <CallNoticeCard
            ref={actionRef}
            notice={notice}
            density={density}
            waitingCount={waitingCount}
            onDismiss={() => close(notice.id)}
            onShowNext={skip}
          />
        </div>
      ) : null}
    </div>
  );
}
