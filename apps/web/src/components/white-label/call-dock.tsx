'use client';

import { useCallRecordingEnabled } from '@hypha-platform/epics';
import { CallDockEngine } from '@web/components/call-dock-engine';
import { ConnectedGlobalCallDock } from '@web/components/connected-global-call-dock';
import { useWhiteLabel, useWhiteLabelNavigate } from './white-label-provider';

/**
 * The main app's call engine and floating call window, on a host with login
 * whose partner site has calls on (mounted by the white-label root layout, so
 * a call stays up across tab changes; a language change reloads the page, as
 * on the main app, and the engine then rejoins the call). Recording and
 * transcripts follow the partner site's `callRecording` switch. The window has
 * no "Space" button: the visitor is already in the Space. `navigate` and
 * `locale` only serve that button, so a window that shows it again on a host
 * keeps the link guard's rule and the page's language.
 */
export function WhiteLabelCallDock() {
  const ctx = useWhiteLabel();
  const navigate = useWhiteLabelNavigate();
  const callRecording = useCallRecordingEnabled();
  return (
    <>
      <CallDockEngine />
      <ConnectedGlobalCallDock
        navigate={navigate}
        locale={ctx?.lang}
        captureAvailable={callRecording}
        showSpaceButton={false}
      />
    </>
  );
}
