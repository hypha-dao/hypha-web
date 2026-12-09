'use client';

import type { ReactNode } from 'react';
import { useGlobalCallDock } from '@hypha-platform/epics/call-dock-api';
import { CallConnectionQualityProvider } from '@hypha-platform/epics/call-quality';

/**
 * The call engine publishes after first paint and does not wrap the page.
 * Badges in the dock and the chat panel read quality from this provider.
 */
export function CallQualityBoundary({ children }: { children: ReactNode }) {
  const { connectionQuality } = useGlobalCallDock();
  return (
    <CallConnectionQualityProvider value={connectionQuality}>
      {children}
    </CallConnectionQualityProvider>
  );
}
