'use client';

import type { ComponentProps } from 'react';
import { GlobalCallDockOverlay } from '@hypha-platform/epics/call-dock-overlay';
import { useMembers } from '../hooks/use-members';
import { CallQualityBoundary } from './call-quality-boundary';

type DockOptions = Pick<
  ComponentProps<typeof GlobalCallDockOverlay>,
  'navigate' | 'locale' | 'captureAvailable'
>;

export function ConnectedGlobalCallDock({
  navigate,
  locale,
  captureAvailable,
}: DockOptions = {}) {
  return (
    <CallQualityBoundary>
      <GlobalCallDockOverlay
        useMembers={useMembers}
        navigate={navigate}
        locale={locale}
        captureAvailable={captureAvailable}
      />
    </CallQualityBoundary>
  );
}
