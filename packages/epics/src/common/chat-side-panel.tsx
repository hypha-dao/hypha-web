'use client';

import React from 'react';
import {
  Sidebar,
  SidebarProvider,
  SidebarResizeHandle,
} from '@hypha-platform/ui';

import { HumanChatPanelErrorBoundary } from './human-chat-panel/human-chat-panel-error-boundary';
import { shouldPreventChatSheetEscapeDismiss } from './human-chat-panel/composer-escape';

type ChatSidePanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Docked width on a wide screen (CSS length). */
  width: string;
  /** The panel content, such as `HumanRightPanel`. */
  panel: React.ReactNode;
  /** The page beside the panel. */
  children: React.ReactNode;
  /** Classes for the wrapper, for a page that scrolls the window. */
  className?: string;
};

/**
 * The chat side panel on the right: docked and resizable on a wide screen,
 * a full-screen sheet on a phone. It holds its own sidebar state and writes
 * no layout variables of the page around it.
 */
export function ChatSidePanel({
  open,
  onOpenChange,
  width,
  panel,
  children,
  className,
}: ChatSidePanelProps) {
  return (
    <SidebarProvider
      className={className}
      defaultOpen={false}
      open={open}
      onOpenChange={onOpenChange}
      style={
        {
          '--sidebar-width': width,
        } as React.CSSProperties
      }
    >
      {children}
      <Sidebar
        side="right"
        variant="sidebar"
        collapsible="offcanvas"
        mobileWidth="100vw"
        className="z-[50]"
        shouldPreventEscapeDismiss={shouldPreventChatSheetEscapeDismiss}
      >
        <SidebarResizeHandle />
        <HumanChatPanelErrorBoundary>{panel}</HumanChatPanelErrorBoundary>
      </Sidebar>
    </SidebarProvider>
  );
}
