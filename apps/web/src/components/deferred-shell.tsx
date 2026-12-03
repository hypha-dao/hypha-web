'use client';

import dynamic from 'next/dynamic';

const AiLeftPanel = dynamic(
  () =>
    import('@hypha-platform/epics/ai-left-panel').then(
      (mod) => mod.AiLeftPanel,
    ),
  { ssr: false },
);

const HumanPanel = dynamic(
  () =>
    import('@web/components/connected-human-right-panel').then(
      (mod) => mod.ConnectedHumanRightPanel,
    ),
  { ssr: false },
);

const HumanTrigger = dynamic(
  () =>
    import('@hypha-platform/epics/human-sidebar-trigger').then(
      (mod) => mod.HumanSidebarTrigger,
    ),
  { ssr: false },
);

const CallOverlay = dynamic(
  () =>
    import('@web/components/connected-global-call-dock').then(
      (mod) => mod.ConnectedGlobalCallDock,
    ),
  { ssr: false },
);

const NotificationCentre = dynamic(
  () =>
    import('@web/components/notification-centre-dialog-host').then(
      (mod) => mod.NotificationCentreDialogHost,
    ),
  { ssr: false },
);

const CallDockEngine = dynamic(
  () =>
    import('@web/components/call-dock-engine').then(
      (mod) => mod.CallDockEngine,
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
  return <HumanTrigger />;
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
