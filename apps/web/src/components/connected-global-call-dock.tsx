'use client';

import type { ComponentProps } from 'react';
import { GlobalCallDockOverlay } from '@hypha-platform/epics/call-dock-overlay';
import { useMembers } from '../hooks/use-members';
import { CallQualityBoundary } from './call-quality-boundary';

type DockOptions = Pick<
  ComponentProps<typeof GlobalCallDockOverlay>,
  'navigate' | 'captureAvailable'
>;

export function ConnectedGlobalCallDock({
  navigate,
  captureAvailable,
}: DockOptions = {}) {
  return (
    <CallQualityBoundary>
      <GlobalCallDockOverlay
        useMembers={useMembers}
        navigate={navigate}
        captureAvailable={captureAvailable}
      />
    </CallQualityBoundary>
  );
}
