'use client';

import {
  useEffect,
  useState,
  type ComponentProps,
  type ComponentType,
} from 'react';
import type { HumanRightPanel } from '@hypha-platform/epics/human-right-panel';

type HumanRightPanelProps = ComponentProps<typeof HumanRightPanel>;
type HumanRightPanelComponent = ComponentType<HumanRightPanelProps>;

/**
 * The chat panel body (`HumanRightPanel`) with everything it brings: the
 * message list, the composer, the call stage and controls, the emoji data.
 * A page whose chat panel was never opened has no use for any of it, so the
 * body is its own chunk and is requested on the first open, not with the page.
 *
 * Only this file may name the module, and only inside `import()`: a static
 * import anywhere in the shell puts the body back in the first load.
 */
let loaded: HumanRightPanelComponent | null = null;
let loading: Promise<HumanRightPanelComponent> | null = null;

/**
 * Requests the chat panel body once. Safe to call again: the same request is
 * returned while it runs and after it succeeded. A failed request is
 * forgotten, so the next call (the panel's Retry) asks again.
 */
export function loadHumanRightPanel(): Promise<HumanRightPanelComponent> {
  if (!loading) {
    loading = import('@hypha-platform/epics/human-right-panel')
      .then((mod) => {
        const component = mod.HumanRightPanel;
        loaded = component;
        return component;
      })
      .catch((error: unknown) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}

/**
 * Starts the request ahead of the open (the pointer is on the chat button),
 * so the body is usually there when the panel slides in. Never throws.
 */
export function preloadHumanRightPanel(): void {
  void loadHumanRightPanel().catch(() => undefined);
}

/**
 * `HumanRightPanel`, requested when this first mounts. Renders nothing until
 * the body arrives. Once it has arrived in this visit, a later mount renders
 * it in the same commit, as the statically imported panel did.
 *
 * A failed request is thrown to the error boundary around the panel; its
 * Retry mounts this again, which asks again.
 */
export function LazyHumanRightPanel(props: HumanRightPanelProps) {
  const [Panel, setPanel] = useState<HumanRightPanelComponent | null>(
    () => loaded,
  );
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);

  useEffect(() => {
    if (Panel) return;
    let current = true;
    loadHumanRightPanel().then(
      (component) => {
        if (current) setPanel(() => component);
      },
      (error: unknown) => {
        if (current) setFailure({ error });
      },
    );
    return () => {
      current = false;
    };
  }, [Panel]);

  if (failure) throw failure.error;
  return Panel ? <Panel {...props} /> : null;
}

/** Forgets the loaded body, so each test starts from a page that never opened chat. */
export function resetHumanRightPanelLoaderForTests(): void {
  loaded = null;
  loading = null;
}
