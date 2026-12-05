'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import {
  clampCallDocumentPipWindowSize,
  type CallDocumentPipWindowMode,
  type CallDocumentPipWindowSize,
} from './human-chat-panel/call-document-pip-window-geometry';

type DocumentPictureInPicture = {
  requestWindow: (options: {
    width: number;
    height: number;
    preferInitialWindowPlacement?: boolean;
  }) => Promise<Window>;
  window: Window | null;
};

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPicture;
  }
}

export type CallDockPipWindowSize = CallDocumentPipWindowSize;

function clampPipWindowSize(
  size: CallDockPipWindowSize,
  mode: CallDocumentPipWindowMode,
): CallDockPipWindowSize {
  return clampCallDocumentPipWindowSize(size, mode);
}

function readPipWindowSize(pipWindow: Window): CallDockPipWindowSize {
  return {
    width: pipWindow.innerWidth,
    height: pipWindow.innerHeight,
  };
}

/**
 * How far the window may be from the wanted size and still count as that size. Chrome
 * rounds to device pixels: at 125 % a 480x320 request opens as 482x322 (measured on
 * Chrome 158, #2856). A tighter check took that for a missing resize.
 */
const PIP_SIZE_TOLERANCE_PX = 4;

/**
 * Resizes the window's *content* (inner size) to `size`. `resizeTo` sets the outer size,
 * frame included, so the frame is added to the target. Absolute, not `resizeBy`: a resize
 * lands later, and a second one before it would add its step to the old size (#2856
 * review). The frame stays the same while a resize is in flight. Throws when the
 * browser refuses the resize.
 */
function resizePipContentTo(pipWindow: Window, size: CallDockPipWindowSize) {
  const frameWidth = Math.max(0, pipWindow.outerWidth - pipWindow.innerWidth);
  const frameHeight = Math.max(
    0,
    pipWindow.outerHeight - pipWindow.innerHeight,
  );
  pipWindow.resizeTo(size.width + frameWidth, size.height + frameHeight);
}

function isPipWindowSize(pipWindow: Window, size: CallDockPipWindowSize) {
  const current = readPipWindowSize(pipWindow);
  return (
    Math.abs(size.width - current.width) <= PIP_SIZE_TOLERANCE_PX &&
    Math.abs(size.height - current.height) <= PIP_SIZE_TOLERANCE_PX
  );
}

/**
 * Resizes the PiP window, or returns the size it could not apply. Chrome only lets a
 * Document PiP resize itself with a user activation *inside the PiP* (measured on
 * Chrome 158: "resizeTo() requires user activation in document picture-in-picture"),
 * so a resize from an effect (e.g. when a share starts) is refused. The caller keeps
 * the refused size and applies it on the next click in the PiP (#2740, callout 5).
 */
function applyPipWindowSize(
  pipWindow: Window,
  size: CallDockPipWindowSize,
  mode: CallDocumentPipWindowMode,
): CallDockPipWindowSize | null {
  const clamped = clampPipWindowSize(size, mode);
  if (isPipWindowSize(pipWindow, clamped)) return null;
  try {
    resizePipContentTo(pipWindow, clamped);
    return null;
  } catch {
    return clamped;
  }
}

/** Mirror theme tokens and typography so portaled dock matches the main app. */
export function copyCallDocumentPipAppearance(
  source: Document,
  target: Document,
) {
  copyDocumentAppearance(source, target);
}

function copyDocumentAppearance(source: Document, target: Document) {
  const sourceHtml = source.documentElement;
  const targetHtml = target.documentElement;
  targetHtml.className = sourceHtml.className;
  targetHtml.lang = sourceHtml.lang;
  for (const attr of sourceHtml.attributes) {
    if (attr.name === 'class' || attr.name === 'lang') continue;
    targetHtml.setAttribute(attr.name, attr.value);
  }

  const rootComputed = getComputedStyle(sourceHtml);
  for (let i = 0; i < rootComputed.length; i += 1) {
    const prop = rootComputed.item(i);
    if (!prop?.startsWith('--')) continue;
    targetHtml.style.setProperty(prop, rootComputed.getPropertyValue(prop));
  }
  const colorScheme = rootComputed.colorScheme;
  if (colorScheme) {
    targetHtml.style.colorScheme = colorScheme;
  }

  target.body.className = source.body.className;
  const bodyComputed = getComputedStyle(source.body);
  target.body.style.fontFamily = bodyComputed.fontFamily;
  target.body.style.fontSize = bodyComputed.fontSize;
  target.body.style.lineHeight = bodyComputed.lineHeight;
  target.body.style.background = 'transparent';
  target.body.style.margin = '0';
  target.body.style.height = '100%';
  target.body.style.overflow = 'hidden';
  target.body.style.userSelect = 'none';
  targetHtml.style.height = '100%';
  targetHtml.style.userSelect = 'none';
}

/**
 * Cloning a `<link>` into a *different* document triggers a real fresh
 * fetch/parse for that document — it isn't already "loaded" just because
 * the source document had it cached. Callers await the returned promise
 * before showing real content, so the PiP window doesn't flash an unstyled
 * button list while the stylesheet is still in flight.
 */
function copyStylesIntoWindow(target: Window): Promise<void> {
  copyDocumentAppearance(document, target.document);

  const seenHrefs = new Set<string>();
  const pendingLoads: Promise<void>[] = [];
  const trackLoad = (link: HTMLLinkElement) => {
    pendingLoads.push(
      new Promise((resolve) => {
        link.addEventListener('load', () => resolve(), { once: true });
        link.addEventListener('error', () => resolve(), { once: true });
      }),
    );
  };

  for (const node of document.head.querySelectorAll(
    'link[rel="stylesheet"], style',
  )) {
    if (node instanceof HTMLLinkElement && node.href) {
      if (seenHrefs.has(node.href)) continue;
      seenHrefs.add(node.href);
    }
    const clone = node.cloneNode(true);
    target.document.head.appendChild(clone);
    if (clone instanceof HTMLLinkElement) trackLoad(clone);
  }

  for (const sheet of document.styleSheets) {
    try {
      if (sheet.href) {
        if (seenHrefs.has(sheet.href)) continue;
        seenHrefs.add(sheet.href);
        const link = target.document.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        target.document.head.appendChild(link);
        trackLoad(link);
        continue;
      }
      const owner = sheet.ownerNode;
      if (owner instanceof HTMLElement) {
        target.document.head.appendChild(owner.cloneNode(true));
      }
    } catch {
      if (sheet.href && !seenHrefs.has(sheet.href)) {
        seenHrefs.add(sheet.href);
        const link = target.document.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        target.document.head.appendChild(link);
        trackLoad(link);
      }
    }
  }

  const allLoaded = Promise.all(pendingLoads).then(() => undefined);
  const safetyTimeout = new Promise<void>((resolve) => {
    setTimeout(resolve, 1200);
  });
  return Promise.race([allLoaded, safetyTimeout]);
}

/**
 * Chrome/Edge Document Picture-in-Picture — keeps the call dock visible when
 * the user switches to another browser tab (Zoom-style floating window).
 *
 * The in-page call dock is already draggable/floating; this API creates a
 * separate always-on-top browser window because a fixed in-tab overlay is
 * hidden when the Hypha tab is in the background.
 */
export function useCallDockDocumentPip(
  dockRef: RefObject<HTMLElement | null>,
  windowSize: CallDockPipWindowSize,
  windowMode: CallDocumentPipWindowMode = 'call',
  options?: {
    /**
     * Runs synchronously inside `closePip`, before the window is closed: the stable dock host
     * must be back in the page by then, or the call media goes down with the window.
     */
    onBeforeClose?: () => void;
  },
) {
  const onBeforeCloseRef = useRef(options?.onBeforeClose);
  onBeforeCloseRef.current = options?.onBeforeClose;
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  /** Latest window, so a `closePip` kept from an earlier render still closes it. */
  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;
  const [isSupported, setIsSupported] = useState(false);
  const [stylesReady, setStylesReady] = useState(false);

  useEffect(() => {
    setIsSupported(
      typeof window !== 'undefined' &&
        typeof window.documentPictureInPicture?.requestWindow === 'function',
    );
  }, []);

  useEffect(() => {
    if (!pipWindow) return;
    const onPageHide = () => setPipWindow(null);
    pipWindow.addEventListener('pagehide', onPageHide);
    return () => pipWindow.removeEventListener('pagehide', onPageHide);
  }, [pipWindow]);

  /** A resize the browser refused, applied on the next click in the PiP. */
  const pendingResizeRef = useRef<{
    size: CallDockPipWindowSize;
    /** The window size when the resize was refused, to tell a later user resize. */
    from: CallDockPipWindowSize;
  } | null>(null);

  useEffect(() => {
    if (!pipWindow) return;
    const from = readPipWindowSize(pipWindow);
    const refused = applyPipWindowSize(pipWindow, windowSize, windowMode);
    pendingResizeRef.current = refused ? { size: refused, from } : null;
  }, [pipWindow, windowMode, windowSize.height, windowSize.width]);

  useEffect(() => {
    if (!pipWindow) return;
    const applyPending = () => {
      const pending = pendingResizeRef.current;
      if (!pending) return;
      const now = readPipWindowSize(pipWindow);
      if (
        Math.abs(now.width - pending.from.width) > 1 ||
        Math.abs(now.height - pending.from.height) > 1
      ) {
        /** The user resized the window meanwhile: their size wins, no snap back. */
        pendingResizeRef.current = null;
        return;
      }
      try {
        // The input is a user activation in the PiP document, so a resize is allowed now.
        resizePipContentTo(pipWindow, pending.size);
        pendingResizeRef.current = null;
      } catch {
        // Still refused: keep it for the next input.
      }
    };
    /**
     * `click`, not `pointerdown`: a mouse press grants the activation on `pointerdown`
     * and it lasts past the release, but resizing there moves the window under the
     * pointer, so the press ends elsewhere and its click is lost (#2856 F2, measured in
     * Chrome 158). Touch and pen grant it on release (`click` follows), the keyboard on
     * `keydown`.
     */
    const events = ['click', 'keydown'] as const;
    const doc = pipWindow.document;
    for (const type of events) doc.addEventListener(type, applyPending, true);
    return () => {
      for (const type of events) {
        doc.removeEventListener(type, applyPending, true);
      }
    };
  }, [pipWindow]);

  const styleLoadGenerationRef = useRef(0);
  /** Counts `closePip` calls, so a window that resolves after a close is discarded. */
  const closeCountRef = useRef(0);

  /**
   * `initial` opens the window at another size than the current mode's, e.g. the
   * narrow share layout when the PiP opens in the share click, before the share runs
   * (the window cannot resize itself later without a click inside it).
   */
  const openPip = useCallback(
    async (initial?: {
      size: CallDockPipWindowSize;
      mode: CallDocumentPipWindowMode;
    }) => {
      const api = window.documentPictureInPicture;
      if (!api?.requestWindow) return false;
      if (pipWindow) return true;

      const closeCountAtRequest = closeCountRef.current;
      const openMode = initial?.mode ?? windowMode;
      const initialSize = clampPipWindowSize(
        initial?.size ?? windowSize,
        openMode,
      );
      const win = await api.requestWindow({
        width: initialSize.width,
        height: initialSize.height,
        preferInitialWindowPlacement: true,
      });
      if (closeCountRef.current !== closeCountAtRequest) {
        /** Closed while the window was opening (e.g. the call ended): do not keep it. */
        if (!win.closed) win.close();
        return false;
      }
      setStylesReady(false);
      pendingResizeRef.current = null;
      setPipWindow(win);
      /**
       * Guards against close+reopen within the load window: without this, the
       * first window's stylesheets could finish loading after the second
       * window opened and incorrectly mark it ready.
       */
      const generation = ++styleLoadGenerationRef.current;
      void copyStylesIntoWindow(win).then(() => {
        if (styleLoadGenerationRef.current === generation && !win.closed) {
          setStylesReady(true);
        }
      });
      return true;
    },
    [pipWindow, windowMode, windowSize.height, windowSize.width],
  );

  const closePip = useCallback(() => {
    closeCountRef.current += 1;
    const current = pipWindowRef.current;
    onBeforeCloseRef.current?.();
    if (current && !current.closed) {
      current.close();
    }
    styleLoadGenerationRef.current += 1;
    setPipWindow(null);
    setStylesReady(false);
  }, []);

  return {
    pipWindow,
    isSupported,
    isOpen: Boolean(pipWindow),
    stylesReady,
    openPip,
    closePip,
  };
}
