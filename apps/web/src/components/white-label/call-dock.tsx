'use client';

import { CallDockEngine } from '@web/components/call-dock-engine';
import { ConnectedGlobalCallDock } from '@web/components/connected-global-call-dock';
import { useWhiteLabel, useWhiteLabelNavigate } from './white-label-provider';

/**
 * The main app's call engine and floating call window, on a host with login
 * whose partner site has calls on (mounted by the white-label root layout, so
 * a call stays up across tab changes; a language change reloads the page, as
 * on the main app, and the engine then rejoins the call). The window's way
 * back to the call's Space follows the link guard's rule in the page's
 * language, and recording and transcripts are not offered.
 */
export function WhiteLabelCallDock() {
  const ctx = useWhiteLabel();
  const navigate = useWhiteLabelNavigate();
  return (
    <>
      <CallDockEngine />
      <ConnectedGlobalCallDock
        navigate={navigate}
        locale={ctx?.lang}
        captureAvailable={false}
      />
    </>
  );
}
