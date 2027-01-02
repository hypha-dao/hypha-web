// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The chat panel gate in the main-app shell. The panel body
 * (`HumanRightPanel`) is its own chunk: it is requested on the first open,
 * not with the page. The module is replaced here by one that counts each
 * read of its `HumanRightPanel` export: the loader reads it once per
 * `import()` it makes, so the count is the number of requests for the body.
 */
const env = vi.hoisted(() => ({
  sidebarOpen: false,
  openMobile: false,
  contextOpen: false,
  isSpace: true,
  isNetwork: false,
  search: '',
  bodyImports: 0,
  bodyMounts: 0,
  bodyUnmounts: 0,
  bodyImportFails: false,
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'garden-space-5d1e' }),
  usePathname: () => '/en/dho/garden-space-5d1e/agreements',
  useRouter: () => ({ push: () => {} }),
  useSearchParams: () => new URLSearchParams(env.search),
}));
vi.mock('@hypha-platform/ui', () => ({
  useSidebar: () => ({ open: env.sidebarOpen, openMobile: env.openMobile }),
}));
vi.mock('@hypha-platform/epics', async () => {
  const { Component, Fragment, createElement } = await import('react');
  /** As the real boundary: shows a fallback with Retry, which mounts the children again. */
  class HumanChatPanelErrorBoundary extends Component<
    { children: React.ReactNode },
    { failed: boolean; nonce: number }
  > {
    state = { failed: false, nonce: 0 };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    componentDidCatch() {}
    render() {
      if (this.state.failed) {
        return createElement(
          'button',
          {
            type: 'button',
            'data-testid': 'chat-crash-retry',
            onClick: () =>
              this.setState((s) => ({ failed: false, nonce: s.nonce + 1 })),
          },
          'retry',
        );
      }
      return createElement(
        Fragment,
        { key: this.state.nonce },
        this.props.children,
      );
    }
  }
  return {
    HumanChatPanelErrorBoundary,
    mainAppChatLocation: () => ({
      locale: 'en',
      spaceSlug: 'garden-space-5d1e',
    }),
    mainAppChatRoutes: () => ({ routes: 'main-app' }),
    useHumanChatPanel: () => ({ open: env.contextOpen }),
    useIsNetworkContext: () => env.isNetwork,
    useIsSpaceContext: () => env.isSpace,
  };
});
vi.mock('@web/hooks/use-members', () => ({ useMembers: () => ({}) }));
vi.mock('../call-quality-boundary', () => ({
  CallQualityBoundary: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="call-quality-boundary">{children}</div>
  ),
}));
vi.mock('@hypha-platform/epics/human-right-panel', async () => {
  const { useEffect } = await import('react');
  function HumanRightPanel(props: {
    useMembers: unknown;
    location: { spaceSlug?: string };
    routes: unknown;
  }) {
    useEffect(() => {
      env.bodyMounts += 1;
      return () => {
        env.bodyUnmounts += 1;
      };
    }, []);
    return (
      <div
        data-testid="chat-panel-body"
        data-space={props.location.spaceSlug}
        data-has-members-hook={typeof props.useMembers === 'function'}
        data-has-routes={Boolean(props.routes)}
      />
    );
  }
  return {
    // Read once by each request for the body, when its `import()` answers.
    get HumanRightPanel() {
      env.bodyImports += 1;
      if (env.bodyImportFails) throw new Error('chunk-load-failed-3b9a');
      return HumanRightPanel;
    },
  };
});

import { ConnectedHumanRightPanel } from '../connected-human-right-panel';
import {
  preloadHumanRightPanel,
  resetHumanRightPanelLoaderForTests,
} from '../lazy-human-right-panel';

const body = () => screen.queryByTestId('chat-panel-body');

/** Lets the gate's effect run and the requested body arrive. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderGate() {
  const view = render(<ConnectedHumanRightPanel />);
  await settle();
  return {
    async update(change: Partial<typeof env>) {
      Object.assign(env, change);
      view.rerender(<ConnectedHumanRightPanel />);
      await settle();
    },
  };
}

beforeEach(() => {
  Object.assign(env, {
    sidebarOpen: false,
    openMobile: false,
    contextOpen: false,
    isSpace: true,
    isNetwork: false,
    search: '',
    bodyImports: 0,
    bodyMounts: 0,
    bodyUnmounts: 0,
    bodyImportFails: false,
  });
  resetHumanRightPanelLoaderForTests();
});
afterEach(cleanup);

describe('ConnectedHumanRightPanel', () => {
  it('does not request or mount the panel body while the panel is closed', async () => {
    const gate = await renderGate();
    // A page change with the panel still closed changes nothing.
    await gate.update({ isSpace: false, isNetwork: true });

    expect(env.bodyImports).toBe(0);
    expect(env.bodyMounts).toBe(0);
    expect(body()).toBeNull();
    expect(screen.queryByTestId('call-quality-boundary')).toBeNull();
  });

  it('requests the body on the first open and mounts it with the shell inputs', async () => {
    const gate = await renderGate();
    await gate.update({ contextOpen: true });

    expect(env.bodyImports).toBe(1);
    expect(env.bodyMounts).toBe(1);
    expect(body()?.getAttribute('data-space')).toBe('garden-space-5d1e');
    expect(body()?.getAttribute('data-has-members-hook')).toBe('true');
    expect(body()?.getAttribute('data-has-routes')).toBe('true');
    // Still inside the call-quality provider the dock and the panel share.
    expect(screen.getByTestId('call-quality-boundary').contains(body())).toBe(
      true,
    );
  });

  it.each([
    ['the docked sidebar', { sidebarOpen: true }],
    ['the phone sheet', { openMobile: true }],
    ['the panel context', { contextOpen: true }],
  ])('mounts at once when %s is already open on load', async (_name, open) => {
    Object.assign(env, open);
    await renderGate();

    expect(env.bodyImports).toBe(1);
    expect(env.bodyMounts).toBe(1);
    expect(body()).not.toBeNull();
  });

  it.each([
    ['?spaceChat=space', 'spaceChat=space'],
    ['?spaceChat=messages', 'spaceChat=messages'],
    ['?signal=', 'signal=signal-slug-8c2f'],
  ])(
    'mounts for the chat deep link %s before the panel opens',
    async (_n, search) => {
      env.search = search;
      await renderGate();

      expect(env.bodyImports).toBe(1);
      expect(env.bodyMounts).toBe(1);
      expect(body()).not.toBeNull();
    },
  );

  it('keeps the body mounted after the panel closes in a space', async () => {
    const gate = await renderGate();
    await gate.update({ contextOpen: true });
    await gate.update({ contextOpen: false });

    expect(body()).not.toBeNull();
    expect(env.bodyUnmounts).toBe(0);

    await gate.update({ contextOpen: true });
    expect(env.bodyMounts).toBe(1);
    expect(env.bodyUnmounts).toBe(0);
    expect(env.bodyImports).toBe(1);
  });

  it('keeps the body mounted after the panel closes on the network', async () => {
    env.isSpace = false;
    env.isNetwork = true;
    const gate = await renderGate();
    await gate.update({ contextOpen: true });
    await gate.update({ contextOpen: false });

    expect(body()).not.toBeNull();
    expect(env.bodyUnmounts).toBe(0);
  });

  it('unmounts on close outside a space and the network, as before, and re-opens without a second request', async () => {
    env.isSpace = false;
    env.isNetwork = false;
    const gate = await renderGate();
    await gate.update({ contextOpen: true });
    expect(env.bodyMounts).toBe(1);

    await gate.update({ contextOpen: false });
    expect(body()).toBeNull();
    expect(env.bodyUnmounts).toBe(1);

    await gate.update({ contextOpen: true });
    expect(body()).not.toBeNull();
    expect(env.bodyMounts).toBe(2);
    expect(env.bodyImports).toBe(1);
  });

  it('a preload requests the body without mounting it, and the open reuses it', async () => {
    const gate = await renderGate();
    preloadHumanRightPanel();
    preloadHumanRightPanel();
    await settle();

    expect(env.bodyImports).toBe(1);
    expect(env.bodyMounts).toBe(0);
    expect(body()).toBeNull();

    await gate.update({ contextOpen: true });
    expect(env.bodyImports).toBe(1);
    expect(env.bodyMounts).toBe(1);
  });

  it('shows the panel fallback when the body cannot be loaded, and Retry asks again', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    env.bodyImportFails = true;
    const gate = await renderGate();
    await gate.update({ contextOpen: true });

    expect(body()).toBeNull();
    expect(env.bodyImports).toBe(1);
    const retry = screen.getByTestId('chat-crash-retry');

    env.bodyImportFails = false;
    await act(async () => {
      retry.click();
    });
    await settle();

    expect(env.bodyImports).toBe(2);
    expect(body()).not.toBeNull();
    errors.mockRestore();
  });

  it('a failed preload does not throw and does not block the open', async () => {
    env.bodyImportFails = true;
    const gate = await renderGate();
    preloadHumanRightPanel();
    await settle();
    expect(env.bodyImports).toBe(1);

    env.bodyImportFails = false;
    await gate.update({ contextOpen: true });
    expect(env.bodyImports).toBe(2);
    expect(body()).not.toBeNull();
  });
});
