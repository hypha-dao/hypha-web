'use client';

import { useEffect, useRef, useState } from 'react';

import { isCallAutoPipSupported } from './call-auto-pip';

type MediaSessionWithPip = {
  setActionHandler: (action: string, handler: (() => void) | null) => void;
};

function readMediaSession(): MediaSessionWithPip | null {
  if (typeof navigator === 'undefined') return null;
  const session = (navigator as { mediaSession?: MediaSessionWithPip })
    .mediaSession;
  return session ?? null;
}

/** Whether this browser offers automatic PiP (feature detection, client only). */
export function useCallAutoPipSupported(): boolean {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSupported(
      isCallAutoPipSupported({
        mediaSession: readMediaSession(),
        documentPictureInPicture: window.documentPictureInPicture ?? null,
      }),
    );
  }, []);
  return supported;
}

/**
 * #2740 milestone 2: registers the media session `enterpictureinpicture` handler
 * while `enabled` (a call is running). The browser calls it when the member leaves
 * the tab; `onEnter` may open the Document PiP without a click.
 */
export function useCallAutoPip({
  enabled,
  onEnter,
}: {
  enabled: boolean;
  onEnter: () => void;
}) {
  const onEnterRef = useRef(onEnter);
  useEffect(() => {
    onEnterRef.current = onEnter;
  }, [onEnter]);

  useEffect(() => {
    if (!enabled) return;
    const session = readMediaSession();
    if (!session) return;
    try {
      session.setActionHandler('enterpictureinpicture', () => {
        onEnterRef.current();
      });
    } catch {
      return;
    }
    return () => {
      try {
        session.setActionHandler('enterpictureinpicture', null);
      } catch {
        // already unsupported
      }
    };
  }, [enabled]);
}
