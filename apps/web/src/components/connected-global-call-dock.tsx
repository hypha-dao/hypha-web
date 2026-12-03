'use client';

import { GlobalCallDockOverlay } from '@hypha-platform/epics/call-dock-overlay';
import { useMembers } from '../hooks/use-members';
import { CallQualityBoundary } from './call-quality-boundary';

export function ConnectedGlobalCallDock() {
  return (
    <CallQualityBoundary>
      <GlobalCallDockOverlay useMembers={useMembers} />
    </CallQualityBoundary>
  );
}
