'use client';

import { GlobalCallDockProvider } from '@hypha-platform/epics/call-dock';

/** Headless call dock. Publishes into the shell store; does not wrap the tree. */
export function CallDockEngine() {
  return <GlobalCallDockProvider headless />;
}
