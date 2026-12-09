'use client';

import { createContext, useContext, type ReactNode } from 'react';
import {
  type CallConnectionLevel,
  type CallOwnStatus,
  type CallConnectionQualityState,
  EMPTY_CALL_CONNECTION_QUALITY,
} from '@hypha-platform/core/client';

/**
 * #2799: debounced connection levels of the active call, provided once next to the call dock so
 * tiles (docked, full view, Document PiP portal) and the banner read them without prop drilling.
 * Kept apart from the dock context so a level change re-renders only the badges and the notice.
 * Outside a provider every level is `ok`, so nothing shows.
 */
const CallConnectionQualityContext = createContext<CallConnectionQualityState>(
  EMPTY_CALL_CONNECTION_QUALITY,
);

export function CallConnectionQualityProvider({
  value,
  children,
}: {
  value: CallConnectionQualityState | undefined;
  children: ReactNode;
}) {
  return (
    <CallConnectionQualityContext.Provider
      value={value ?? EMPTY_CALL_CONNECTION_QUALITY}
    >
      {children}
    </CallConnectionQualityContext.Provider>
  );
}

/** Shown level of a remote participant (LiveKit sid = the tile feed's `deviceId`). */
export function useCallParticipantConnectionLevel(
  participantSid: string | null | undefined,
): CallConnectionLevel {
  const { remoteBySid } = useContext(CallConnectionQualityContext);
  const sid = participantSid?.trim();
  if (!sid) return 'ok';
  return remoteBySid.get(sid) ?? 'ok';
}

/** Shown level of the local member's own connection. */
export function useLocalCallConnectionLevel(): CallConnectionLevel {
  return useContext(CallConnectionQualityContext).local;
}

/**
 * #2863: the member's own status (good, weak, lost, reconnecting, checking), always, not only
 * when it is bad. Null outside a call, so nothing renders there.
 */
export function useLocalCallConnectionStatus(): CallOwnStatus | null {
  return useContext(CallConnectionQualityContext).localStatus;
}
