'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS,
  CALL_FULLSCREEN_REARM_SKIP_ATTR,
  isCallBrowserFullscreenSupported,
  shouldRearmCallFullscreenOnInput,
} from './call-browser-fullscreen';

type UseCallBrowserFullscreenOptions = {
  /**
   * The call is maximized in this page (not docked small, not in the PiP). Only
   * then may a fullscreen dropped by a tab switch come back on the next input.
   */
  rearmAllowed: boolean;
  /**
   * Keep an armed re-entry but ignore input for now (the call is in the PiP, e.g.
   * the automatic PiP after a tab switch): it applies again once the PiP closes.
   */
  rearmPaused?: boolean;
  /**
   * The member left fullscreen through the browser (Esc, the browser's exit
   * control), not through our controls and not because the tab was switched.
   */
  onMemberExit?: () => void;
};

/**
 * #2740 milestone 1: the Fullscreen API for the call dock (page root, see
 * `call-browser-fullscreen.ts`). Tracks only fullscreen this hook entered, so a
 * fullscreen video elsewhere on the page is left alone.
 */
export function useCallBrowserFullscreen({
  rearmAllowed,
  rearmPaused = false,
  onMemberExit,
}: UseCallBrowserFullscreenOptions) {
  const [isSupported, setIsSupported] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [isArmed, setIsArmed] = useState(false);
  /** We entered the current fullscreen (vs. another element or none). */
  const ownsRef = useRef(false);
  /** Our own `exit()` is in flight, so the next exit is not the member's. */
  const exitRequestedRef = useRef(false);
  /** Pending decision for an exit we did not ask for: Esc, or a tab switch. */
  const exitDecisionTimerRef = useRef<number | null>(null);
  const onMemberExitRef = useRef(onMemberExit);
  useEffect(() => {
    onMemberExitRef.current = onMemberExit;
  }, [onMemberExit]);

  const clearExitDecision = useCallback(() => {
    if (exitDecisionTimerRef.current != null) {
      window.clearTimeout(exitDecisionTimerRef.current);
      exitDecisionTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    setIsSupported(
      typeof document !== 'undefined' &&
        isCallBrowserFullscreenSupported(document),
    );
  }, []);

  const enter = useCallback(async (): Promise<boolean> => {
    if (typeof document === 'undefined') return false;
    if (!isCallBrowserFullscreenSupported(document)) return false;
    const root = document.documentElement;
    if (document.fullscreenElement === root && ownsRef.current) return true;
    try {
      await root.requestFullscreen({ navigationUI: 'hide' });
      ownsRef.current = true;
      exitRequestedRef.current = false;
      clearExitDecision();
      setIsArmed(false);
      setIsActive(true);
      return true;
    } catch {
      // No user activation, blocked by permissions policy, or not allowed now.
      return false;
    }
  }, [clearExitDecision]);

  const exit = useCallback(() => {
    setIsArmed(false);
    clearExitDecision();
    if (typeof document === 'undefined') return;
    if (!ownsRef.current || !document.fullscreenElement) return;
    exitRequestedRef.current = true;
    void document.exitFullscreen().catch(() => {
      exitRequestedRef.current = false;
    });
  }, [clearExitDecision]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onFullscreenChange = () => {
      const root = document.documentElement;
      if (document.fullscreenElement === root && ownsRef.current) {
        setIsActive(true);
        return;
      }
      if (!ownsRef.current) return;
      ownsRef.current = false;
      setIsActive(false);
      if (exitRequestedRef.current) {
        exitRequestedRef.current = false;
        return;
      }
      /**
       * Chrome drops fullscreen on a tab switch and hides the page a few ms later.
       * Wait briefly: a hide in that time means a tab switch (arm re-entry),
       * otherwise the member left (Esc, the browser's control).
       */
      clearExitDecision();
      exitDecisionTimerRef.current = window.setTimeout(() => {
        exitDecisionTimerRef.current = null;
        if (document.visibilityState === 'hidden') {
          setIsArmed(true);
          return;
        }
        onMemberExitRef.current?.();
      }, CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS);
    };
    const onVisibilityChange = () => {
      if (exitDecisionTimerRef.current == null) return;
      if (document.visibilityState !== 'hidden') return;
      clearExitDecision();
      setIsArmed(true);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearExitDecision();
    };
  }, [clearExitDecision]);

  useEffect(() => {
    if (!rearmAllowed) setIsArmed(false);
  }, [rearmAllowed]);

  useEffect(() => {
    if (!isArmed || !rearmAllowed || rearmPaused) return;
    if (typeof document === 'undefined') return;
    const onInput = (event: MouseEvent | KeyboardEvent) => {
      if (document.visibilityState !== 'visible') return;
      const target = event.target;
      const skipTarget =
        target instanceof Element &&
        target.closest(`[${CALL_FULLSCREEN_REARM_SKIP_ATTR}]`) != null;
      if (skipTarget) {
        // The member picked a view control (restore, full screen, PiP): that click decides.
        setIsArmed(false);
        return;
      }
      const rearm = shouldRearmCallFullscreenOnInput(
        event instanceof KeyboardEvent
          ? { kind: 'keydown', key: event.key, skipTarget }
          : { kind: 'click', skipTarget },
      );
      if (!rearm) return;
      setIsArmed(false);
      void enter();
    };
    document.addEventListener('click', onInput, true);
    document.addEventListener('keydown', onInput, true);
    return () => {
      document.removeEventListener('click', onInput, true);
      document.removeEventListener('keydown', onInput, true);
    };
  }, [enter, isArmed, rearmAllowed, rearmPaused]);

  useEffect(() => {
    return () => {
      if (
        ownsRef.current &&
        typeof document !== 'undefined' &&
        document.fullscreenElement
      ) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, []);

  return { isSupported, isActive, isArmed, enter, exit };
}
