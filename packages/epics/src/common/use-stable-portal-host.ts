'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

/**
 * One `div` created once and never replaced: the call dock always portals into it, and the host
 * is physically moved between the page body and the Document PiP body. Moving a node keeps its
 * `<video>`/`<audio>` playing (no pause, no reload), where changing the React portal container
 * would unmount the whole dock. React listens on the portal container, so events keep working
 * wherever the host is.
 */
export type StablePortalHost = {
  /** The host once it is attached to the page (null until then, and on the server). */
  host: HTMLDivElement | null;
  /** True while the host really is inside the PiP window's body. */
  hostInPip: boolean;
  /** Move the host back to the main document body, synchronously. Idempotent. */
  returnToMain: () => void;
  /** Move the host into `win`'s body, synchronously. */
  moveToWindow: (win: Window) => void;
};

function createHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.setAttribute('data-hypha-call-dock-host', '');
  /** No box of its own: the dock inside keeps its `fixed` (page) or `100%` (PiP) sizing. */
  host.style.display = 'contents';
  return host;
}

export function useStablePortalHost(): StablePortalHost {
  const [host] = useState<HTMLDivElement | null>(() =>
    typeof document === 'undefined' ? null : createHost(),
  );
  const [attached, setAttached] = useState(false);
  const [hostInPip, setHostInPip] = useState(false);
  /**
   * False once the owner unmounted. Layout cleanups run before passive ones, so a passive
   * `returnToMain` (PiP follower cleanup) after unmount must not put an empty host back.
   */
  const aliveRef = useRef(false);

  /** Declared first so a StrictMode re-run removes the host before the next attach. */
  useLayoutEffect(() => {
    if (!host) return;
    aliveRef.current = true;
    if (host.parentNode !== document.body) document.body.appendChild(host);
    setAttached(true);
    return () => {
      aliveRef.current = false;
      host.remove();
      setAttached(false);
      setHostInPip(false);
    };
  }, [host]);

  const returnToMain = useCallback(() => {
    if (!host || !aliveRef.current) return;
    if (host.ownerDocument !== document || host.parentNode !== document.body) {
      document.body.appendChild(host);
    }
    setHostInPip(false);
  }, [host]);

  const moveToWindow = useCallback(
    (win: Window) => {
      if (!host || !aliveRef.current || win.closed) return;
      const body = win.document.body;
      if (host.parentNode !== body) body.appendChild(host);
      setHostInPip(true);
    },
    [host],
  );

  return {
    host: attached ? host : null,
    hostInPip,
    returnToMain,
    moveToWindow,
  };
}

/**
 * Keeps the host where the PiP says it should be: in the PiP body once the window exists and its
 * styles are ready (until then the dock stays in the page and the PiP shows a loading view), and
 * back in the page body the moment the PiP window goes away. The move back is synchronous in the
 * native `pagehide` listener, because React state (`setPipWindow(null)`) lands after the window
 * is already gone.
 */
export function useStablePortalHostFollowsPip(
  portal: Pick<StablePortalHost, 'returnToMain' | 'moveToWindow'>,
  pipWindow: Window | null,
  pipStylesReady: boolean,
): void {
  const { returnToMain, moveToWindow } = portal;

  useLayoutEffect(() => {
    if (!pipWindow || !pipStylesReady) return;
    moveToWindow(pipWindow);
  }, [moveToWindow, pipWindow, pipStylesReady]);

  useEffect(() => {
    if (!pipWindow) return;
    pipWindow.addEventListener('pagehide', returnToMain);
    return () => {
      pipWindow.removeEventListener('pagehide', returnToMain);
      /** The window is gone or being replaced: never leave the host inside it. */
      returnToMain();
    };
  }, [pipWindow, returnToMain]);
}
