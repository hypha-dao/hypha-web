'use client';

import dynamic from 'next/dynamic';

import { withBootReady } from '@hypha-platform/epics/boot-hold';

import { preloadHumanRightPanel } from './lazy-human-right-panel';

// Not gated on open: closed, this component is the left icon rail and the
// menu, and it listens for the events that open the conversation.
const AiLeftPanel = dynamic(
  () =>
    import('@hypha-platform/epics/ai-left-panel').then((mod) =>
      withBootReady('ai-panel', mod.AiLeftPanel),
    ),
  { ssr: false },
);

// The gate only: it mounts the chat panel body on the first open, and the
// body is its own chunk, requested then (see `lazy-human-right-panel`).
const HumanPanel = dynamic(
  () =>
    import('@web/components/connected-human-right-panel').then((mod) =>
      withBootReady('human-panel', mod.ConnectedHumanRightPanel),
    ),
  { ssr: false },
);

const HumanTrigger = dynamic(
  () =>
    import('@hypha-platform/epics/human-sidebar-trigger').then((mod) =>
      withBootReady<{ onOpenIntent?: () => void }>(
        'human-trigger',
        mod.HumanSidebarTrigger,
      ),
    ),
  { ssr: false },
);

const CallOverlay = dynamic(
  () =>
    import('@web/components/connected-global-call-dock').then((mod) =>
      withBootReady('call-overlay', mod.ConnectedGlobalCallDock),
    ),
  { ssr: false },
);

const NotificationCentre = dynamic(
  () =>
    import('@web/components/notification-centre-dialog-host').then((mod) =>
      withBootReady('notifications', mod.NotificationCentreDialogHost),
    ),
  { ssr: false },
);

const CallDockEngine = dynamic(
  () =>
    import('@web/components/call-dock-engine').then((mod) =>
      withBootReady('call-dock', mod.CallDockEngine),
    ),
  { ssr: false },
);

export function DeferredAiPanel({
  enableSpaceMemory,
}: {
  enableSpaceMemory: boolean;
}) {
  return <AiLeftPanel enableSpaceMemory={enableSpaceMemory} />;
}

export function DeferredHumanPanel() {
  return <HumanPanel />;
}

export function DeferredHumanTrigger() {
  // Pointer or focus on the chat button: fetch the panel body before the click.
  return <HumanTrigger onOpenIntent={preloadHumanRightPanel} />;
}

export function DeferredCallOverlay() {
  return <CallOverlay />;
}

export function DeferredNotificationCentre() {
  return <NotificationCentre />;
}

export function DeferredCallDock() {
  return <CallDockEngine />;
}
