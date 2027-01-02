'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from 'next/navigation';
import {
  HumanChatPanelErrorBoundary,
  mainAppChatLocation,
  mainAppChatRoutes,
  useHumanChatPanel,
  useIsNetworkContext,
  useIsSpaceContext,
} from '@hypha-platform/epics';
import { useSidebar } from '@hypha-platform/ui';
import { useMembers } from '@web/hooks/use-members';
import { CallQualityBoundary } from './call-quality-boundary';
import { LazyHumanRightPanel } from './lazy-human-right-panel';

function isSpaceChatDeepLink(value: string | null | undefined): boolean {
  const raw = value?.trim();
  return (
    raw === 'messages' ||
    raw === 'space' ||
    raw === 'ecosystem' ||
    raw === 'public'
  );
}

function isHumanChatDeepLink(
  searchParams: {
    get: (key: string) => string | null;
  } | null,
): boolean {
  if (!searchParams) return false;
  if (isSpaceChatDeepLink(searchParams.get('spaceChat'))) return true;
  return Boolean(searchParams.get('signal')?.trim());
}

/**
 * The chat panel's location and links on a main-app page, read from the
 * address. Pathname wins; a stale `params.id` from an earlier Space route
 * is used only on a real Space address.
 */
function useMainAppChatPanelInputs() {
  const pathname = usePathname() ?? '';
  const params = useParams<{ id?: string }>();
  const paramId = typeof params?.id === 'string' ? params.id : null;
  const router = useRouter();
  const location = useMemo(
    () => mainAppChatLocation({ pathname, paramId }),
    [pathname, paramId],
  );
  const routes = useMemo(
    () =>
      mainAppChatRoutes({
        pathname,
        locale: location.locale,
        navigate: (href) => router.push(href),
      }),
    [pathname, location.locale, router],
  );
  return { location, routes };
}

/**
 * The gate of the chat panel: always mounted in the shell, and light. It
 * mounts the panel body on the first open (or a chat deep link), and the body
 * is requested only then (`LazyHumanRightPanel`). Everything that must work
 * while the panel is closed lives outside the body: the open state and the
 * open requests (`PanelProviders`), the deep-link opener and the layout
 * widths (`PanelWrapLayout`), the chat button, and the call engine and dock.
 */
export function ConnectedHumanRightPanel() {
  const { open: sidebarOpen, openMobile } = useSidebar();
  const { open: contextOpen } = useHumanChatPanel();
  const isSpace = useIsSpaceContext();
  const isNetwork = useIsNetworkContext();
  const searchParams = useSearchParams();
  const hasChatDeepLink = isHumanChatDeepLink(searchParams);
  const [hasOpened, setHasOpened] = useState(false);
  const { location, routes } = useMainAppChatPanelInputs();
  const panelOpen = sidebarOpen || openMobile || contextOpen;

  useEffect(() => {
    // `?spaceChat=` / `?signal=` must mount the panel so HumanRightPanel can
    // open that room — otherwise the lazy gate leaves the side panel closed.
    if (panelOpen || hasChatDeepLink) {
      setHasOpened(true);
    } else if (!isSpace && !isNetwork) {
      setHasOpened(false);
    }
  }, [panelOpen, isSpace, isNetwork, hasChatDeepLink]);

  if (!hasOpened && !hasChatDeepLink) {
    return null;
  }

  return (
    <CallQualityBoundary>
      <HumanChatPanelErrorBoundary>
        <LazyHumanRightPanel
          useMembers={useMembers}
          location={location}
          routes={routes}
        />
      </HumanChatPanelErrorBoundary>
    </CallQualityBoundary>
  );
}
