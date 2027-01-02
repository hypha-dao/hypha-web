// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The deferred pieces of the main-app shell. With the chat panel closed, the
 * pieces that work while it is closed (the chat button, the call engine, the
 * call dock, the notification centre, the left rail) are mounted, and the
 * chat panel body is not requested. Pointing at the chat button requests the
 * body ahead of the click, without opening anything.
 */
const env = vi.hoisted(() => ({
  panelOpen: false,
  bodyImports: 0,
  bodyMounts: 0,
}));

// As `next/dynamic` with `ssr: false`: the chunk is asked for when the
// component first renders, and nothing shows until it has arrived.
vi.mock('next/dynamic', async () => {
  const { useEffect, useState, createElement } = await import('react');
  return {
    default: (loader: () => Promise<React.ComponentType<object>>) =>
      function Dynamic(props: object) {
        const [Loaded, setLoaded] =
          useState<React.ComponentType<object> | null>(null);
        useEffect(() => {
          let current = true;
          void loader().then((component) => {
            if (current) setLoaded(() => component);
          });
          return () => {
            current = false;
          };
        }, []);
        return Loaded ? createElement(Loaded, props) : null;
      },
  };
});
vi.mock('@hypha-platform/epics/boot-hold', () => ({
  withBootReady: (_id: string, component: unknown) => component,
}));
vi.mock('@hypha-platform/epics/ai-left-panel', () => ({
  AiLeftPanel: (props: { enableSpaceMemory: boolean }) => (
    <div
      data-testid="left-rail"
      data-space-memory={String(props.enableSpaceMemory)}
    />
  ),
}));
vi.mock('@hypha-platform/epics/human-sidebar-trigger', () => ({
  HumanSidebarTrigger: (props: { onOpenIntent?: () => void }) => (
    <button
      type="button"
      data-testid="chat-button"
      onPointerEnter={props.onOpenIntent}
      onFocus={props.onOpenIntent}
    />
  ),
}));
vi.mock('@web/components/connected-global-call-dock', () => ({
  ConnectedGlobalCallDock: () => <div data-testid="call-dock-overlay" />,
}));
vi.mock('@web/components/notification-centre-dialog-host', () => ({
  NotificationCentreDialogHost: () => <div data-testid="notifications" />,
}));
vi.mock('@web/components/call-dock-engine', () => ({
  CallDockEngine: () => <div data-testid="call-engine" />,
}));
// The real gate and the real loader, with the page around them replaced.
vi.mock('next/navigation', () => ({
  useParams: () => ({}),
  usePathname: () => '/en/my-spaces',
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@hypha-platform/ui', () => ({
  useSidebar: () => ({ open: false, openMobile: false }),
}));
vi.mock('@hypha-platform/epics', () => ({
  HumanChatPanelErrorBoundary: ({
    children,
  }: {
    children: React.ReactNode;
  }) => <>{children}</>,
  mainAppChatLocation: () => ({ locale: 'en' }),
  mainAppChatRoutes: () => ({}),
  useHumanChatPanel: () => ({ open: env.panelOpen }),
  useIsNetworkContext: () => false,
  useIsSpaceContext: () => true,
}));
vi.mock('@web/hooks/use-members', () => ({ useMembers: () => ({}) }));
vi.mock('@web/components/call-quality-boundary', () => ({
  CallQualityBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('@hypha-platform/epics/human-right-panel', async () => {
  const { useEffect } = await import('react');
  function HumanRightPanel() {
    useEffect(() => {
      env.bodyMounts += 1;
    }, []);
    return <div data-testid="chat-panel-body" />;
  }
  return {
    // Read once by each request for the body, when its `import()` answers.
    get HumanRightPanel() {
      env.bodyImports += 1;
      return HumanRightPanel;
    },
  };
});

import {
  DeferredAiPanel,
  DeferredCallDock,
  DeferredCallOverlay,
  DeferredHumanPanel,
  DeferredHumanTrigger,
  DeferredNotificationCentre,
} from '../deferred-shell';
import { resetHumanRightPanelLoaderForTests } from '../lazy-human-right-panel';

const Shell = () => (
  <>
    <DeferredCallDock />
    <DeferredAiPanel enableSpaceMemory />
    <DeferredHumanPanel />
    <DeferredHumanTrigger />
    <DeferredCallOverlay />
    <DeferredNotificationCentre />
  </>
);

/** Lets the deferred chunks arrive and their effects run. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  env.panelOpen = false;
  env.bodyImports = 0;
  env.bodyMounts = 0;
  resetHumanRightPanelLoaderForTests();
});
afterEach(cleanup);

describe('the deferred shell with the chat panel closed', () => {
  it('mounts the always-on pieces and does not request the chat panel body', async () => {
    render(<Shell />);
    await settle();

    expect(screen.getByTestId('chat-button')).toBeTruthy();
    expect(screen.getByTestId('call-engine')).toBeTruthy();
    expect(screen.getByTestId('call-dock-overlay')).toBeTruthy();
    expect(screen.getByTestId('notifications')).toBeTruthy();
    // The left rail is the closed AI panel: it is mounted with the page.
    expect(
      screen.getByTestId('left-rail').getAttribute('data-space-memory'),
    ).toBe('true');

    expect(env.bodyImports).toBe(0);
    expect(env.bodyMounts).toBe(0);
    expect(screen.queryByTestId('chat-panel-body')).toBeNull();
  });

  it.each([
    ['the pointer', (button: HTMLElement) => fireEvent.pointerEnter(button)],
    ['the keyboard focus', (button: HTMLElement) => fireEvent.focus(button)],
  ])(
    'requests the body when %s reaches the chat button, without mounting it',
    async (_name, reach) => {
      render(<Shell />);
      await settle();

      reach(screen.getByTestId('chat-button'));
      reach(screen.getByTestId('chat-button'));
      await settle();

      expect(env.bodyImports).toBe(1);
      expect(env.bodyMounts).toBe(0);
      expect(screen.queryByTestId('chat-panel-body')).toBeNull();
    },
  );

  it('mounts the body once the panel opens, beside the always-on pieces', async () => {
    const view = render(<Shell />);
    await settle();

    env.panelOpen = true;
    view.rerender(<Shell />);
    await settle();

    expect(env.bodyImports).toBe(1);
    expect(env.bodyMounts).toBe(1);
    expect(screen.getByTestId('chat-panel-body')).toBeTruthy();
    expect(screen.getByTestId('call-engine')).toBeTruthy();
    expect(screen.getByTestId('call-dock-overlay')).toBeTruthy();
  });
});

/**
 * A static import of the chat panel body anywhere in the shell puts it back
 * in the first load, and no rendered output shows that: only the source does.
 */
describe('the chat panel body stays out of the shell chunks', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const source = (file: string) => readFileSync(join(dir, file), 'utf8');
  /** Module specifiers of the static `import … from` / `export … from` statements that load code. */
  const staticImports = (text: string) =>
    [
      ...text.matchAll(
        /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
      ),
    ].map((match) => match[1] ?? '');
  /** Names imported from the epics index, which re-exports the body. */
  const epicsIndexNames = (text: string) =>
    [
      ...text.matchAll(
        /import\s*\{([^}]*)\}\s*from\s*['"]@hypha-platform\/epics['"]/g,
      ),
    ].flatMap((match) =>
      (match[1] ?? '')
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    );

  it.each([
    'deferred-shell.tsx',
    'connected-human-right-panel.tsx',
    'lazy-human-right-panel.tsx',
  ])('%s has no static import of the body', (file) => {
    const text = source(file);
    expect(staticImports(text)).not.toContain(
      '@hypha-platform/epics/human-right-panel',
    );
    expect(epicsIndexNames(text)).not.toContain('HumanRightPanel');
  });

  it('the loader asks for the body with import()', () => {
    expect(source('lazy-human-right-panel.tsx')).toMatch(
      /\bimport\(\s*'@hypha-platform\/epics\/human-right-panel'\s*\)/,
    );
  });

  it('the guard itself reads static imports and skips type-only ones', () => {
    expect(
      staticImports(
        [
          "import { A } from 'loads-a';",
          "import type { B } from 'type-only-b';",
          "import {\n  C,\n} from 'loads-c';",
          "import 'loads-side-effect';",
          "export { D } from 'loads-d';",
        ].join('\n'),
      ),
    ).toEqual(['loads-a', 'loads-c', 'loads-side-effect', 'loads-d']);
  });
});
