'use client';

import {
  useState,
  useCallback,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  type ElementType,
  type ReactNode,
} from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useAuthentication } from '@hypha-platform/authentication';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ChevronDown,
  Globe2,
  LayoutGrid,
  Menu,
  PanelLeftClose,
  PanelRightClose,
  Rows3,
  Settings,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  Category,
  Space,
  SpaceFlags,
  COHERENCES_SWR_KEY,
  useCreateSpaceOrchestrator,
  useCreateAgreementOrchestrator,
  useJwt,
  useMatrix,
  useMe,
  useSpaceBySlug,
  useSpacesBySlugs,
} from '@hypha-platform/core/client';
import { mutate } from 'swr';
import {
  SidebarHeader,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Button,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import {
  AiPanelHeader,
  AiPanelMessages,
  AiPanelSuggestions,
  AiPanelChatBar,
  type AiPanelDraftAttachment,
} from './ai-panel';
import { OptimizedAvatarImage } from './optimized-avatar-image';
import { toLinkPrefetch, useEnergyOverviewIdleGate } from './use-after-idle';
import { getDhoSpaceContextPath } from './get-dho-space-context-path';
import { HYPHA_SPACE_SWITCH_LINK_ATTR } from './main-column-scroll';
import { getDhoSpaceSlugFromPathname } from './get-dho-space-slug-from-pathname';
import { spaceSettingsHref } from './app-navigation-session';
import {
  buildSpaceSectionNavItems,
  namedSpaceScreen,
  type SpaceSectionNavKey,
} from './space-section-nav';
import { SPACE_SECTION_NAV_ICONS } from './space-section-nav-icons';
import {
  buildWalletSectionNavItems,
  isWalletSectionNavActive,
} from '../wallet/components/wallet-section-nav';
import {
  buildMessagesSectionNavItems,
  isMessagesSectionNavActive,
  isMessagesSectionPath,
} from '../people/components/messages-section-nav';
import {
  HOME_VIEW_EVENT,
  readHomeView,
  writeHomeView,
  type HomeView,
} from '../people/components/member-home-view';
import { MobileSpacesSubnav } from '../people/components/mobile-spaces-subnav';
import { useSpaceEnergy } from '../treasury/hooks/use-space-energy';
import type { Locale } from '@hypha-platform/i18n';
import { getLocaleFromPath } from './get-locale-from-path';
import {
  isMemberHomePath,
  isMySpacesPath,
  isNetworkAiPath,
} from './use-is-space-context';
import {
  MY_SPACES_LISTING_EVENT,
  readMySpacesListing,
  writeMySpacesListing,
  type MySpacesListing,
} from '../spaces/components/my-spaces-listing';
import {
  NETWORK_AI_CHAT_ID,
  readNetworkAiChatMessages,
  saveNetworkAiChatMessages,
} from './network-ai-chat-persistence';
import { useAiPanel, useHumanChatPanel } from './human-chat-panel-context';
import {
  useCompactHeaderMode,
  useCompactPanelsMode,
  useIsMobile,
} from '@hypha-platform/ui';
import { useConfig } from 'wagmi';
import { convertFilesToParts } from './ai-panel/convert-files-to-parts';
import { CHAT_ATTACHMENT_MAX_SIZE_LABEL } from '@hypha-platform/core/client';
import { resolveSpaceDisplayLogoUrl } from '../spaces/utils/resolve-space-display-logo-url';
import {
  UserSpaceState,
  useUserSpaceState,
} from '../spaces/hooks/use-user-space-state.web3.rpc';
import { useSpaceDiscoverability } from '../spaces/hooks/use-space-discoverability';
import {
  checkAccess,
  canInteractInSpace,
} from '../spaces/utils/transparency-access';
import { SpaceAccessDenied } from '../spaces/components/space-access-denied';
import { AiPanelSubscriptionBanner } from '../spaces/components/ai-panel-subscription-banner';
import { useSalesBanner } from '../spaces/hooks/use-sales-banner';
import {
  MAX_VISIBLE_RECENT_SPACES,
  readRecentSpaceSlugs,
  subscribeRecentSpaceSlugs,
  syncRecentSpacesForActiveSlug,
} from './recent-space-history';
import {
  recordMobilizedAiAgentsForQuestion,
  transferMobilizedAiAgentsToSpace,
} from './ai-agent-competencies';
import {
  AI_ONBOARDING_SEED_EVENT,
  ONBOARDING_SETUP_MODE,
  applyOnboardingContextForUserText,
  dispatchAiOnboardingSeedAck,
  ensureSpaceSetupContext,
  isSpaceSetupContext,
  isPostCreateOnboardingPhase,
  readOnboardingConversationContext,
  resolveChatTransportBody,
  shouldAttachOnboardingContext,
  shouldBypassSpaceMembershipForOnboarding,
  resolveSetupContextForUserMessage,
  saveOnboardingConversationContext,
  clearOnboardingConversationContext,
  clearOnboardingChatMessages,
  consumeOnboardingOpenAiPanelPending,
  consumeOnboardingContinuationPrompt,
  readOnboardingChatMessages,
  saveOnboardingChatMessages,
  getPostOnboardingLandingPath,
  getPostOnboardingContinuationPrompt,
  type OnboardingConversationContext,
} from './ai-onboarding-context';
import {
  onboardingLocationFromCreatePayload,
  onboardingTransparencyFromCreatePayload,
  onboardingJoinMethodFromCreatePayload,
} from './onboarding-create-payload';
import {
  extractOnboardingVisualAssetsFromMessages,
  mergeVisualAssetsIntoCreatePayload,
} from './onboarding-visual-assets';
import {
  preparePostRootOnboardingHandoff,
  syncEcosystemBlueprintInContext,
  markEcosystemBlueprintNodeCreated,
} from './onboarding-ecosystem-blueprint';
import {
  isOnboardingWalletHandoffPayloadHandled,
  isOnboardingWalletHandoffSlugComplete,
  walletCreateScope,
  shouldShowCreateSpaceWalletError,
  markOnboardingWalletHandoffPayloadHandled,
  markOnboardingWalletHandoffSlugComplete,
  markOnboardingWalletSessionActive,
} from './onboarding-wallet-handoff';
import {
  applyOnboardingLocationToContext,
  formatOnboardingLocationSubmitMessage,
  onboardingSpaceLocationFromPicker,
  skippedOnboardingSpaceLocation,
} from './onboarding-location-ui';
import {
  applyOnboardingActivationToContext,
  formatOnboardingActivationSubmitMessage,
  type OnboardingActivationMethod,
} from './onboarding-activation-ui';
import {
  applyOnboardingSetupJourneyToContext,
  formatOnboardingSetupJourneySubmitMessage,
  type OnboardingSetupJourney,
} from './onboarding-setup-journey-ui';
import { getOnboardingSetupJourneySubmitLabels } from './onboarding-picker-message-i18n';
import {
  applyOnboardingDiscoverabilityToContext,
  applyOnboardingTransparencyToContext,
  formatOnboardingDiscoverabilitySubmitMessage,
  formatOnboardingTransparencySubmitMessage,
  type OnboardingTransparencyMessageLabels,
} from './onboarding-transparency-ui';
import {
  applyOnboardingEntryMethodToContext,
  formatOnboardingEntryMethodSubmitMessage,
  type OnboardingEntryMethod,
} from './onboarding-entry-method-ui';
import {
  applyOnboardingVotingMethodToContext,
  formatOnboardingVotingMethodSubmitMessage,
  type OnboardingVotingMethod,
} from './onboarding-voting-method-ui';
import {
  getChangeVotingMethodProposalPath,
  writeOnboardingVotingMethodResubmitData,
} from './onboarding-voting-method-navigation';
import {
  completeVotingMethodGovernanceWalkthrough,
  hasActiveVotingMethodDraft,
} from './onboarding-governance-proposal-walkthrough';
import {
  inferOnboardingVotingMethodFromConversation,
  shouldOpenOnboardingVotingMethodProposal,
} from './onboarding-voting-method-inference';
import type { OnboardingTransparencyMatrix } from './ai-onboarding-context';
import { isInteractiveCreatePath } from './get-path-function';
import { readSpaceVoiceOn, writeSpaceVoiceOn } from './ai-panel-discovery-mode';
import {
  buildMemberHomeVoiceSessionContext,
  buildSpaceAdvisorVoiceSessionContext,
  type VoiceSessionContext,
} from './space-voice-session-context';
import {
  collectGovernancePrepareNavigationKeys,
  findLatestAiPanelNavigationTarget,
  findLatestPrepareGovernanceProposalUpdate,
  IMMEDIATE_AUTO_NAVIGATION_TOOLS,
  isAtNavigationTarget,
  shouldSkipStaleOverviewAutoNavigation,
  type AiPanelNavigationTarget,
} from './ai-tool-navigation';
import {
  GOVERNANCE_PROPOSAL_PUBLISHED_EVENT,
  isGovernancePrepareNavigationStale,
  markGovernancePrepareNavigationKeysStale,
  writeGovernanceProposalResubmitPayload,
} from './governance-proposal-navigation';
import { readActiveProposalFormSnapshot } from './active-proposal-form-snapshot';
import {
  enableProposalAiWalkthrough,
  isProposalAiWalkthroughActive,
  PROPOSAL_AI_WALKTHROUGH_KEY,
  writeProposalFormFocusIfChanged,
} from './proposal-form-focus';
import { mergeActiveGovernanceProposalFromPrepareOutput } from './governance-proposal-walkthrough-session';
import {
  isProposalCreateFormPath,
  isSameAppPath,
} from './proposal-form-navigation';
import {
  appendVoiceTranscriptTurn,
  buildRecentTranscriptSummaryFromChatMessages,
  toStoredOnboardingChatMessages,
} from './onboarding-voice-transcript-bridge';
import {
  consumeKeepAiPanelOpen,
  markKeepAiPanelOpen,
} from './ai-panel-session';
import {
  clearSpaceAiChatMessages,
  readSpaceAiChatMessages,
  saveSpaceAiChatMessages,
  SPACE_AI_CHAT_UPDATED_EVENT,
  type SpaceAiChatUpdatedDetail,
} from './space-ai-chat-persistence';
import { setHomeLeftPanelVoiceActive } from './home-left-panel-voice';
import { useOnboardingVoiceDiscovery } from './use-onboarding-voice-discovery';
import {
  readHomeActed,
  readHomeChoices,
} from '../people/components/member-home-resume';
import type { SpaceLocationValue } from '../spaces/components/space-location-picker';

function extractAssistantTextFromMessage(
  message: ChatUIMessage | undefined,
): string {
  if (!message || message.role !== 'assistant') return '';
  const parts = message.parts ?? [];
  return parts
    .filter(
      (part): part is { type: 'text'; text: string } => part.type === 'text',
    )
    .map((part) => part.text)
    .join('\n')
    .trim();
}

type ChatUIMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  parts?: Array<
    { type: 'text'; text: string } | { type: string; [k: string]: unknown }
  >;
  toolInvocations?: Array<Record<string, unknown>>;
};

const DEBUG = process.env.NEXT_PUBLIC_CHAT_DEBUG === 'true';
const MENU_BUTTON_CLASS =
  'h-10 w-full rounded-none border-0 border-b border-transparent bg-transparent p-0 text-sm font-medium text-foreground shadow-none transition-colors hover:border-transparent hover:bg-transparent hover:text-foreground active:bg-transparent data-[active=true]:border-accent-9 data-[active=true]:!bg-transparent data-[active=true]:text-foreground data-[active=true]:shadow-none group-data-[collapsible=icon]:!h-10 group-data-[collapsible=icon]:!w-full group-data-[collapsible=icon]:!rounded-none group-data-[collapsible=icon]:!bg-transparent group-data-[collapsible=icon]:!p-0 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-current';
const ICON_COLUMN_CLASS = 'flex h-10 w-10 shrink-0 items-center justify-center';
const MENU_ROW_LINK_BASE_CLASS = 'flex h-full w-full min-w-0 items-center';
const MENU_ROW_LINK_EXPANDED_CLASS = 'pl-1.5';
const MENU_ROW_LINK_COLLAPSED_CLASS = 'justify-center';
const MENU_TRIGGER_CANVAS_CLASS =
  'box-border flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-none border border-border/70 bg-transparent p-0 text-muted-foreground shadow-none outline-none ring-0 transition-colors hover:bg-foreground/5 hover:text-foreground';
const MENU_CLOSE_BUTTON_CLASS =
  'flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-none text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground';
const RECENT_SPACE_AVATAR_CLASS =
  'flex size-6 shrink-0 aspect-square items-center justify-center overflow-hidden rounded-full';
/**
 * Collapsed icon rail and the top-left hamburger menu share one surface.
 * Light: white. Dark: card (#1c1c1c), not the page ground.
 */
const NAV_CHROME_SURFACE_CLASS = 'bg-background-2 dark:bg-background-5';

/** Screen list scrolls; Settings + recent stay pinned. Chevron when more below. */
function LeftMenuScrollSection({
  nav,
  footer,
  moreLabel,
}: {
  nav: ReactNode;
  footer?: ReactNode;
  moreLabel: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateCanScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollDown(false);
      return;
    }
    setCanScrollDown(el.scrollHeight - el.clientHeight - el.scrollTop > 1);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateCanScroll();
    const ro = new ResizeObserver(() => updateCanScroll());
    ro.observe(el);
    const inner = el.firstElementChild;
    if (inner) ro.observe(inner);
    window.addEventListener('resize', updateCanScroll);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateCanScroll);
    };
  }, [updateCanScroll]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          className="narrow-scrollbar h-full overflow-y-auto overflow-x-hidden p-2 pt-4"
          onScroll={updateCanScroll}
        >
          {nav}
        </div>
        {canScrollDown ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center bg-gradient-to-t from-background-2 from-35% to-transparent pb-0.5 pt-5 dark:from-background-5">
            <button
              type="button"
              className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-none text-muted-foreground transition-colors hover:text-foreground"
              aria-label={moreLabel}
              onClick={() => {
                scrollRef.current?.scrollBy({ top: 48, behavior: 'smooth' });
              }}
            >
              <ChevronDown className="craft-icon" />
            </button>
          </div>
        ) : null}
      </div>
      {footer ? <div className="flex shrink-0 flex-col">{footer}</div> : null}
    </div>
  );
}

type AiLeftPanelProps = {
  enableSpaceMemory?: boolean;
  /** Conversation on the page, without the icon rail. */
  embed?: 'page';
};

type NavItem = {
  key: string;
  label: string;
  icon: ElementType;
  href: string;
  active: boolean;
  disabled?: boolean;
  external?: boolean;
  onSelect?: () => void;
};

function formatChatStreamErrorMessage(error: unknown): string {
  const rawMessage =
    error instanceof Error && error.message.trim().length > 0
      ? error.message.trim()
      : typeof error === 'string'
      ? error.trim()
      : '';
  if (!rawMessage) return '';
  if (
    rawMessage.includes('FUNCTION_PAYLOAD_TOO_LARGE') ||
    rawMessage.includes('Request Entity Too Large') ||
    rawMessage.toLowerCase().includes('entity too large')
  ) {
    return `The attachment is too large to send with this message. Use a file under ${CHAT_ATTACHMENT_MAX_SIZE_LABEL} or remove other attachments and try again.`;
  }
  if (
    rawMessage.includes('An error occurred in the Server Components render') ||
    rawMessage.toLowerCase().includes('digest')
  ) {
    return 'The assistant could not respond right now. Please try again in a moment.';
  }
  return rawMessage;
}

export function AiLeftPanel({
  enableSpaceMemory = false,
  embed,
}: AiLeftPanelProps) {
  const { isAuthenticated, isLoading, getAccessToken } = useAuthentication();
  const matrix = useMatrix();
  const params = useParams<{ id?: string; lang?: string }>();
  const pathname = usePathname();
  const prefetchNav = useEnergyOverviewIdleGate();
  const isOnboardingPath = isInteractiveCreatePath(pathname);
  const [onboardingContext, setOnboardingContext] = useState<
    OnboardingConversationContext | undefined
  >(() => readOnboardingConversationContext());
  const spaceSlugFromPath = useMemo(
    () => getDhoSpaceSlugFromPathname(pathname),
    [pathname],
  );
  /** Prefer pathname: AiLeftPanel mounts in root layout where `id` is often missing for `/dho/[id]/...` routes. */
  const spaceSlug = spaceSlugFromPath ?? params?.id;
  const t = useTranslations('AiPanel');
  const tCommon = useTranslations('Common');
  const tModalAside = useTranslations('ModalAside');
  const tCoherence = useTranslations('CoherenceTab');
  const tSelectNavigation = useTranslations('SelectNavigationAction');
  const tTreasury = useTranslations('TreasuryTab');
  const tSpaces = useTranslations('Spaces');
  const tNetwork = useTranslations('NetworkExchange');
  const tMyWallet = useTranslations('MyWallet');
  const tConnections = useTranslations('Connections');
  const tNavigation = useTranslations('Navigation');
  const tHome = useTranslations('MemberHome');
  const [homeView, setHomeView] = useState<HomeView>('ai');
  const [mySpacesListing, setMySpacesListing] =
    useState<MySpacesListing>('spaces');
  useEffect(() => {
    const sync = () => setHomeView(readHomeView());
    sync();
    window.addEventListener(HOME_VIEW_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(HOME_VIEW_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  useEffect(() => {
    const sync = () => setMySpacesListing(readMySpacesListing());
    sync();
    window.addEventListener(MY_SPACES_LISTING_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(MY_SPACES_LISTING_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const router = useRouter();
  const config = useConfig();
  const { resolvedTheme } = useTheme();
  const { jwt } = useJwt();
  const lang = getLocaleFromPath(pathname);
  const isCompactHeader = useCompactHeaderMode();
  const isCompactPanels = useCompactPanelsMode();
  const isMobile = useIsMobile();
  const mutuallyExclusivePanels = isCompactPanels || isMobile === true;
  const { space } = useSpaceBySlug(spaceSlug ?? '');
  const effectiveSpaceWeb3Id = space?.web3SpaceId ?? undefined;
  const { access: spaceActivityAccess, isLoading: isDiscoverabilityLoading } =
    useSpaceDiscoverability({
      spaceId: effectiveSpaceWeb3Id ? BigInt(effectiveSpaceWeb3Id) : undefined,
    });
  const { userState: userSpaceState, isLoading: isUserSpaceStateLoading } =
    useUserSpaceState({
      spaceSlug,
      space,
      spaceId: effectiveSpaceWeb3Id,
    });
  const hasSpaceActivityAccess = checkAccess(
    spaceActivityAccess,
    userSpaceState,
  );
  const blockSpaceAiForActivityAccess =
    Boolean(spaceSlug) &&
    !isUserSpaceStateLoading &&
    !isDiscoverabilityLoading &&
    !hasSpaceActivityAccess;
  const attachOnboardingForActiveSpace = useMemo(
    () =>
      shouldAttachOnboardingContext(onboardingContext, {
        spaceSlug,
        isOnboardingPath,
      }),
    [isOnboardingPath, onboardingContext, spaceSlug],
  );
  const isOnboardingSetup = attachOnboardingForActiveSpace;
  const bypassOnboardingMembership = useMemo(
    () =>
      shouldBypassSpaceMembershipForOnboarding(onboardingContext, {
        spaceSlug,
        isOnboardingPath,
      }),
    [isOnboardingPath, onboardingContext, spaceSlug],
  );
  const blockSpaceAiForMembership =
    Boolean(spaceSlug) &&
    !isOnboardingPath &&
    !bypassOnboardingMembership &&
    !isUserSpaceStateLoading &&
    !canInteractInSpace(userSpaceState);
  const { status: spacePaymentStatus, isLoading: isSpacePaymentStatusLoading } =
    useSalesBanner({
      spaceId: effectiveSpaceWeb3Id,
    });
  const blockSpaceAiForSubscription =
    Boolean(spaceSlug) &&
    Boolean(effectiveSpaceWeb3Id) &&
    !bypassOnboardingMembership &&
    !isSpacePaymentStatusLoading &&
    spacePaymentStatus === 'expired';
  const blockSpaceAiForInteraction =
    blockSpaceAiForMembership || blockSpaceAiForSubscription;
  const {
    open: isAiOpen,
    overlayVisible,
    openAiPanel,
    closeAiPanel,
    setAiOverlayVisible,
    showAiOverlay,
    hideAiOverlay,
  } = useAiPanel();
  const [micOn, setMicOn] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [voiceReady, setVoiceReady] = useState(false);

  // Home, messages, wallet, my spaces, and network share one Network AI
  // discussion. Space / ecosystem and interactive create keep their own paths.
  const isMemberAiSurface =
    !spaceSlug?.trim() && !isOnboardingPath && isNetworkAiPath(pathname);
  const voicePrefSlug =
    spaceSlug?.trim() || (isMemberAiSurface ? 'member' : undefined);

  useEffect(() => {
    // Both start off. Turning either on keeps that choice until they turn it off.
    setMicOn(readSpaceVoiceOn(voicePrefSlug, 'mic'));
    setSoundOn(readSpaceVoiceOn(voicePrefSlug, 'sound'));
    setVoiceReady(true);
  }, [voicePrefSlug]);

  const conversationOpen =
    (isAiOpen || embed === 'page') &&
    !blockSpaceAiForActivityAccess &&
    !blockSpaceAiForInteraction &&
    (Boolean(spaceSlug?.trim()) || isMemberAiSurface);
  const dialogue = conversationOpen && voiceReady && (micOn || soundOn);
  const isVoiceInterview = dialogue;
  const {
    open: rightOpen,
    closeHumanChatPanel,
    openHumanChatPanel,
    openCoherenceChat,
  } = useHumanChatPanel();
  const { spaces: activeSpaces } = useSpacesBySlugs(
    spaceSlug ? [spaceSlug] : [],
    false,
  );
  const { person: me } = useMe();
  const { data: spaceEnergyData } = useSpaceEnergy(spaceSlugFromPath);
  const activeSpaceName =
    activeSpaces?.[0]?.title?.trim() || spaceSlug?.trim() || undefined;
  const activeSpaceChatRoomId = activeSpaces?.[0]?.chatRoomId?.trim() || null;
  const userAvatarUrl = me?.avatarUrl?.trim() || null;
  const userDisplayName =
    [me?.name, me?.surname].filter(Boolean).join(' ').trim() ||
    me?.nickname?.trim() ||
    null;
  const assistantAvatarUrl = resolveSpaceDisplayLogoUrl(
    activeSpaces?.[0],
    resolvedTheme === 'dark' ? 'dark' : 'light',
  );
  const [input, setInput] = useState('');
  const aiWalletCreateInFlightRef = useRef(false);
  const handledWalletPayloadKeyRef = useRef<string | null>(null);
  const aiWalletProposalInFlightRef = useRef(false);
  const handledWalletProposalPayloadKeyRef = useRef<string | null>(null);
  const completedVotingMethodToolKeyRef = useRef<string | null>(null);
  const openVotingMethodFromChatRef = useRef<
    (userText: string, assistantText: string) => Promise<boolean>
  >(async () => false);
  const [draftAttachments, setDraftAttachments] = useState<
    AiPanelDraftAttachment[]
  >([]);
  const draftAttachmentsRef = useRef<AiPanelDraftAttachment[]>([]);
  draftAttachmentsRef.current = draftAttachments;
  const autoRetryingRef = useRef(false);
  const lastAutoRetriedMessageIdRef = useRef<string | null>(null);
  const [recentSpaceSlugs, setRecentSpaceSlugs] = useState<string[]>(() =>
    readRecentSpaceSlugs(),
  );
  const pendingSeedPromptRef = useRef<string | null>(null);
  const pendingSeedAttachmentsRef = useRef<File[]>([]);
  const lastAutoTransitionSpaceSlugRef = useRef<string | null>(null);
  // Slugs of nested spaces created through the wallet flow in this panel.
  // Their completion must not run the root-space handoff.
  const nestedWalletCreateSlugsRef = useRef<Set<string>>(new Set());
  // The latest wallet create attempt, so its error shows only where it started.
  const walletCreateAttemptIdRef = useRef(0);
  const [walletCreateAttempt, setWalletCreateAttempt] = useState<{
    id: number;
    scope: string;
    nestedFailed: boolean;
  } | null>(null);
  const transferredMobilizedAgentsSlugRef = useRef<string | null>(null);
  const lastAutoNavigationKeyRef = useRef<string | null>(null);
  /** True only after this page load has started an AI turn. */
  const hasSeenGenerationRef = useRef(false);
  /** Navigation already in the restored chat. Reloading must not follow it. */
  const sealedNavigationKeyRef = useRef<string | null>(null);
  const lastPrepareGovernanceResubmitKeyRef = useRef<string | null>(null);
  const wasOnProposalCreatePathRef = useRef(false);
  const lastMcpNavigationTargetSpaceSlugRef = useRef<string | null>(null);
  const lastChatSpaceSlugRef = useRef<string | null>(spaceSlug?.trim() || null);
  const skipNextChatResetRef = useRef(false);
  const onboardingHandoffHydratedRef = useRef(false);
  const chatHydratedForSlugRef = useRef<string | null>(null);
  // One shared id across network screens so the discussion continues.
  // Space / ecosystem stays slug-keyed and unchanged.
  const spaceChatId = spaceSlug?.trim()
    ? `space-ai-${spaceSlug.trim()}`
    : NETWORK_AI_CHAT_ID;
  const {
    createSpace: createSpaceWithWalletFlow,
    space: walletCreatedSpace,
    reset: resetCreateSpaceWalletFlow,
    isError: isCreateSpaceWithWalletFlowError,
    errors: createSpaceWithWalletFlowErrors,
  } = useCreateSpaceOrchestrator({ authToken: jwt, config });
  const currentWalletCreateScope = walletCreateScope(
    spaceChatId,
    onboardingContext?.createdSpaceSlug,
  );
  const showNestedWalletCreateError =
    walletCreateAttempt?.nestedFailed === true &&
    walletCreateAttempt.scope === currentWalletCreateScope;
  const showCreateSpaceWithWalletFlowError = shouldShowCreateSpaceWalletError({
    isError: isCreateSpaceWithWalletFlowError,
    attempt: walletCreateAttempt,
    currentScope: currentWalletCreateScope,
    createdSpaceSlug: onboardingContext?.createdSpaceSlug,
    currentSpaceSlugComplete: Boolean(
      spaceSlug?.trim() &&
        isOnboardingWalletHandoffSlugComplete(spaceSlug.trim()),
    ),
  });
  const {
    createAgreement: createAgreementWithWalletFlow,
    isError: isCreateAgreementWithWalletFlowError,
    errors: createAgreementWithWalletFlowErrors,
  } = useCreateAgreementOrchestrator({ authToken: jwt, config });

  useEffect(() => {
    if (createAgreementWithWalletFlowErrors.length === 0) return;
    console.error(
      '[AiLeftPanel] wallet agreement flow errors:',
      createAgreementWithWalletFlowErrors,
    );
  }, [createAgreementWithWalletFlowErrors]);

  const completeOnboardingWalletHandoff = useCallback(
    (slug: string) => {
      const normalized = slug.trim();
      if (!normalized) return;
      markOnboardingWalletHandoffSlugComplete(normalized);
      markOnboardingWalletSessionActive();
      resetCreateSpaceWalletFlow();
    },
    [resetCreateSpaceWalletFlow],
  );

  useEffect(() => {
    const slug = onboardingContext?.createdSpaceSlug?.trim();
    if (!slug) return;
    markOnboardingWalletHandoffSlugComplete(slug);
    markOnboardingWalletSessionActive();
    resetCreateSpaceWalletFlow();
  }, [onboardingContext?.createdSpaceSlug, resetCreateSpaceWalletFlow]);

  const recentSpaceLookupSlugs = useMemo(
    () =>
      recentSpaceSlugs
        .filter((slug): slug is string => typeof slug === 'string' && !!slug)
        .slice(0, MAX_VISIBLE_RECENT_SPACES),
    [recentSpaceSlugs],
  );
  const { spaces: recentSpacesData, error: recentSpacesError } =
    useSpacesBySlugs(recentSpaceLookupSlugs, false);
  const isSectionActive = useCallback(
    (
      section:
        | 'overview'
        | 'coherence'
        | 'ecosystem-navigation'
        | 'agreements'
        | 'members'
        | 'calendar'
        | 'pipeline'
        | 'treasury'
        | 'energy'
        | 'rewards'
        | 'memory'
        | 'context'
        | 'wallet',
    ) => {
      if (!spaceSlug) return false;
      if (
        section === 'agreements' &&
        pathname.includes(`/dho/${spaceSlug}/`) &&
        (pathname.includes('/space-configuration') ||
          pathname.includes('/select-settings-action'))
      ) {
        return false;
      }
      const base = `/${lang}/dho/${spaceSlug}/${section}`;
      return pathname === base || pathname.startsWith(`${base}/`);
    },
    [lang, pathname, spaceSlug],
  );

  const sectionNavItems = useMemo<NavItem[]>(() => {
    if (!spaceSlug) return [];
    const labelFor = (key: SpaceSectionNavKey): string => {
      const fallback = (() => {
        switch (key) {
          case 'overview':
            return tCommon('overview');
          case 'agreements':
            return tCommon('Agreements');
          case 'quests':
            return tCommon('quests');
          case 'members':
            return tCommon('Members');
          case 'treasury':
            return tCommon('Treasury');
          case 'wallet':
            return tNavigation('myWallet');
          case 'messages':
            return tNavigation('chat');
          case 'calendar':
            return tCommon('Calendar');
          case 'coherence':
            return tCommon('Signals');
          case 'pipeline':
            return tCommon('Pipeline');
          case 'energy':
            return tCommon('Energy');
          case 'rewards':
            return tTreasury('rewardsSection.title');
          case 'memory':
            return tCoherence('spaceMemory');
          case 'context':
            return tCommon('context');
          case 'ecosystem-navigation':
            return tSelectNavigation('ecosystem');
          default:
            return key;
        }
      })();
      return namedSpaceScreen(key, fallback, space?.screenLayout, lang);
    };
    return buildSpaceSectionNavItems({
      lang,
      spaceSlug,
      pathname,
      pipelineEnabled: Boolean(space?.pipelineEnabled),
      energyEnabled: Boolean(spaceEnergyData?.enabled),
      coherenceEnabled: true,
      memoryEnabled: enableSpaceMemory,
      screenLayout: space?.screenLayout,
    }).map((item) => ({
      key: item.key === 'coherence' ? 'signals' : item.key,
      label: labelFor(item.key),
      icon: SPACE_SECTION_NAV_ICONS[item.key],
      href: item.href,
      active:
        item.key === 'agreements' ? isSectionActive('agreements') : item.active,
    }));
  }, [
    enableSpaceMemory,
    isSectionActive,
    lang,
    pathname,
    space?.pipelineEnabled,
    space?.screenLayout,
    spaceEnergyData?.enabled,
    spaceSlug,
    tCommon,
    tCoherence,
    tNavigation,
    tSelectNavigation,
    tTreasury,
  ]);

  const networkNavItems = useMemo<NavItem[]>(() => {
    if (spaceSlug || !lang) return [];
    const base = `/${lang}/network`;
    const onNetwork = pathname === base || pathname.startsWith(`${base}/`);
    if (!onNetwork) return [];
    const links = [
      {
        key: 'network',
        label: tNetwork('navNetwork'),
        href: base,
        icon: Globe2,
      },
      {
        key: 'exchange',
        label: tNetwork('navExchange'),
        href: `${base}/exchange`,
        icon: ArrowLeftRight,
      },
    ] as const;
    return links.map((link) => ({
      key: link.key,
      label: link.label,
      icon: link.icon,
      href: link.href,
      active:
        link.href === base
          ? pathname === base || pathname === `${base}/`
          : pathname === link.href || pathname.startsWith(`${link.href}/`),
    }));
  }, [lang, pathname, spaceSlug, tNetwork]);

  const walletNavItems = useMemo<NavItem[]>(() => {
    if (spaceSlug || !lang) return [];
    if (!pathname.includes('/my-wallet')) return [];
    const base = `/${lang}/my-wallet`;
    return buildWalletSectionNavItems(base).map((item) => ({
      key: item.key,
      label: tMyWallet(item.labelKey),
      icon: item.icon,
      href: item.href,
      active: isWalletSectionNavActive(item, pathname),
    }));
  }, [lang, pathname, spaceSlug, tMyWallet]);

  const homeNavItems = useMemo<NavItem[]>(() => {
    if (spaceSlug || !isMemberHomePath(pathname)) return [];
    return [
      {
        key: 'home-ai',
        label: tHome('viewAi'),
        icon: Sparkles,
        href: '',
        active: homeView === 'ai',
        onSelect: () => writeHomeView('ai'),
      },
      {
        key: 'home-classic',
        label: tHome('viewClassic'),
        icon: Rows3,
        href: '',
        active: homeView === 'classic',
        onSelect: () => writeHomeView('classic'),
      },
    ];
  }, [homeView, pathname, spaceSlug, tHome]);

  const spacesNavItems = useMemo<NavItem[]>(() => {
    if (spaceSlug || !isMySpacesPath(pathname)) return [];
    return [
      {
        key: 'my-spaces-cards',
        label: tSpaces('navSpaces'),
        icon: LayoutGrid,
        href: '',
        active: mySpacesListing === 'spaces',
        onSelect: () => writeMySpacesListing('spaces'),
      },
      {
        key: 'my-spaces-ecosystems',
        label: tSpaces('navEcosystems'),
        icon: Target,
        href: '',
        active: mySpacesListing === 'ecosystems',
        onSelect: () => writeMySpacesListing('ecosystems'),
      },
    ];
  }, [mySpacesListing, pathname, spaceSlug, tSpaces]);

  const messagesNavItems = useMemo<NavItem[]>(() => {
    if (spaceSlug || !lang) return [];
    if (!isMessagesSectionPath(pathname)) return [];
    const base = `/${lang}/messages`;
    return buildMessagesSectionNavItems(base).map((item) => ({
      key: item.key,
      label: tConnections(item.labelKey),
      icon: item.icon,
      href: item.href,
      active: isMessagesSectionNavActive(item, pathname),
    }));
  }, [lang, pathname, spaceSlug, tConnections]);

  const menuNavItems =
    sectionNavItems.length > 0
      ? sectionNavItems
      : networkNavItems.length > 0
      ? networkNavItems
      : walletNavItems.length > 0
      ? walletNavItems
      : homeNavItems.length > 0
      ? homeNavItems
      : spacesNavItems.length > 0
      ? spacesNavItems
      : messagesNavItems;

  const isSpaceSettingsActive = useMemo(
    () =>
      Boolean(spaceSlug) &&
      pathname.includes(`/dho/${spaceSlug}/`) &&
      pathname.includes('/select-settings-action'),
    [pathname, spaceSlug],
  );
  const isSpaceSettingsDisabled =
    isUserSpaceStateLoading ||
    userSpaceState !== UserSpaceState.LOGGED_IN_SPACE;
  const spaceSettingsItem = useMemo(() => {
    if (!spaceSlug) return null;
    return {
      key: 'space-settings',
      label: tModalAside('spaceSettings'),
      icon: Settings,
      href: spaceSettingsHref(lang, spaceSlug, pathname),
      active: isSpaceSettingsActive,
      disabled: isSpaceSettingsDisabled,
    };
  }, [
    isSpaceSettingsActive,
    isSpaceSettingsDisabled,
    lang,
    pathname,
    spaceSlug,
    tModalAside,
  ]);

  useEffect(() => {
    if (!recentSpacesError) return;
    console.warn('[AiLeftPanel] spaces fetch failed', {
      slugs: recentSpaceLookupSlugs,
      error: recentSpacesError,
    });
  }, [recentSpacesError, recentSpaceLookupSlugs]);

  useEffect(() => {
    const unsubscribe = subscribeRecentSpaceSlugs((slugs) =>
      setRecentSpaceSlugs(slugs),
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    setRecentSpaceSlugs(syncRecentSpacesForActiveSlug(spaceSlug));
  }, [spaceSlug]);

  const recentSpaces = useMemo(() => {
    if (recentSpaceSlugs.length === 0 || recentSpacesData.length === 0)
      return [];
    const bySlug = new Map(
      recentSpacesData.map((space) => [space.slug, space]),
    );
    return recentSpaceSlugs
      .map((slug) => bySlug.get(slug))
      .filter((space): space is Space => space != null)
      .filter((space) => space.slug !== spaceSlug)
      .slice(0, MAX_VISIBLE_RECENT_SPACES);
  }, [recentSpaceSlugs, recentSpacesData, spaceSlug]);

  const suggestionItems = useMemo(() => {
    const card = (id: string) => ({
      id,
      prompt: t(`suggestions.${id}`),
      tagLabel: t(`suggestionTags.${id}`),
    });
    // Member surfaces: the left panel is the network outlook. Home keeps the
    // personal prompts. Builder and funder keep their own network prompts.
    if (isMemberAiSurface) {
      const orientation = me?.primaryOrientation;
      const ids =
        orientation === 'builder'
          ? [
              'networkBuilderKnow',
              'findResources',
              'networkBuilderNeeds',
              'networkBuilderPeople',
              'networkBuilderWatch',
            ]
          : orientation === 'investor'
          ? [
              'findProject',
              'networkInvestorAsks',
              'networkInvestorCapital',
              'networkInvestorOpen',
              'sharedNeeds',
            ]
          : [
              'networkMemberUseful',
              'networkMemberDecisions',
              'networkMemberPeople',
              'sharedNeeds',
              'networkMemberSpaces',
            ];
      return ids.map(card);
    }
    return [
      ...(!spaceSlug ? [card('createSpace'), card('createEcosystem')] : []),
      card('spaceHealth'),
      card('nextSignal'),
      card('blindSpot'),
      card('summarizeDiscussion'),
      card('spaceMemory'),
      card('valueFlows'),
    ];
  }, [isMemberAiSurface, me?.primaryOrientation, spaceSlug, t]);

  const welcomeText = useMemo(() => {
    if (!isMemberAiSurface) return t('welcome');
    if (me?.primaryOrientation === 'builder') {
      return t('welcomeNetworkBuilder');
    }
    if (me?.primaryOrientation === 'investor') {
      return t('welcomeNetworkFunder');
    }
    return t('welcomeNetworkMember');
  }, [isMemberAiSurface, me?.primaryOrientation, t]);

  const handleOverlayClose = useCallback(() => {
    hideAiOverlay();
    closeAiPanel();
  }, [closeAiPanel, hideAiOverlay]);

  // Expanded hamburger menu only. The collapsed icon rail must not call this:
  // a screen change from the rail keeps useAiPanel().open unchanged. Closing
  // the conversation stays on its own close control (handleOverlayClose).
  const handleExpandedMenuNavigation = useCallback(() => {
    if (!isCompactHeader) return;
    hideAiOverlay();
  }, [hideAiOverlay, isCompactHeader]);

  const renderSectionNavItem = useCallback(
    (item: NavItem, mode: 'expanded' | 'collapsed', keyPrefix: string) => {
      const showLabel = mode === 'expanded';
      const isDisabled = item.disabled === true;
      const iconClassName = 'craft-icon';
      const labelClassName = 'min-w-0 truncate';
      const rowClassName = `${MENU_ROW_LINK_BASE_CLASS} ${
        showLabel ? MENU_ROW_LINK_EXPANDED_CLASS : MENU_ROW_LINK_COLLAPSED_CLASS
      } ${isDisabled ? 'cursor-not-allowed opacity-50' : ''}`;

      const iconAndLabel = (
        <>
          <span className={ICON_COLUMN_CLASS}>
            <item.icon className={iconClassName} strokeWidth={1.25} />
          </span>
          {showLabel ? (
            <span className={labelClassName}>{item.label}</span>
          ) : null}
        </>
      );
      const closeIfExpanded = () => {
        if (mode !== 'collapsed') handleExpandedMenuNavigation();
      };
      const control =
        isDisabled || item.onSelect ? (
          <button
            type="button"
            aria-label={item.label}
            aria-current={item.active ? 'page' : undefined}
            disabled={isDisabled}
            onClick={() => {
              if (isDisabled) return;
              item.onSelect?.();
              closeIfExpanded();
            }}
            className={rowClassName}
          >
            {iconAndLabel}
          </button>
        ) : item.external ? (
          <a
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={item.label}
            onClick={closeIfExpanded}
            className={rowClassName}
          >
            {iconAndLabel}
          </a>
        ) : (
          <Link
            href={item.href}
            scroll={false}
            prefetch={toLinkPrefetch(prefetchNav)}
            onClick={mode === 'collapsed' ? undefined : closeIfExpanded}
            aria-label={item.label}
            aria-current={item.active ? 'page' : undefined}
            className={rowClassName}
          >
            {iconAndLabel}
          </Link>
        );

      return (
        <SidebarMenuItem key={`${keyPrefix}-${item.key}`}>
          <SidebarMenuButton
            asChild
            tooltip={!showLabel ? item.label : undefined}
            forceTooltip={!showLabel}
            isActive={item.active}
            className={MENU_BUTTON_CLASS}
          >
            {control}
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    },
    [handleExpandedMenuNavigation, prefetchNav],
  );

  const renderRecentSpaceItem = useCallback(
    (
      space: Space,
      index: number,
      mode: 'expanded' | 'collapsed',
      keyPrefix: string,
    ) => {
      const showLabel = mode === 'expanded';
      const isRecentActive = space.slug === spaceSlug;
      const href = getDhoSpaceContextPath({
        pathname,
        lang,
        spaceSlug: space.slug,
        space,
      });
      const safeHref = href ?? `/${lang}/dho/${space.slug}/agreements`;
      const recentSpaceIcon = resolveSpaceDisplayLogoUrl(
        space,
        resolvedTheme === 'dark' ? 'dark' : 'light',
      );

      return (
        <SidebarMenuItem key={`${keyPrefix}-${space.slug}-${index}`}>
          <SidebarMenuButton
            asChild
            tooltip={!showLabel ? space.title : undefined}
            forceTooltip={!showLabel}
            isActive={isRecentActive}
            className={MENU_BUTTON_CLASS}
          >
            <Link
              href={safeHref}
              scroll={false}
              prefetch={toLinkPrefetch(prefetchNav)}
              {...{ [HYPHA_SPACE_SWITCH_LINK_ATTR]: '' }}
              onClick={
                mode === 'collapsed' ? undefined : handleExpandedMenuNavigation
              }
              aria-label={space.title}
              aria-current={isRecentActive ? 'page' : undefined}
              className={`${MENU_ROW_LINK_BASE_CLASS} ${
                showLabel
                  ? MENU_ROW_LINK_EXPANDED_CLASS
                  : MENU_ROW_LINK_COLLAPSED_CLASS
              }`}
            >
              <span className={ICON_COLUMN_CLASS}>
                <span
                  className={`${RECENT_SPACE_AVATAR_CLASS} ${
                    isRecentActive
                      ? 'ring-accent-9/45'
                      : 'group-hover:ring-border/80'
                  }`}
                >
                  <OptimizedAvatarImage
                    src={recentSpaceIcon ?? undefined}
                    alt={space.title}
                    pixelSize={24}
                    className="block h-full w-full rounded-full object-cover object-center"
                    fallback={
                      <span className="text-xs font-semibold text-muted-foreground">
                        {space.title.slice(0, 1).toUpperCase()}
                      </span>
                    }
                  />
                </span>
              </span>
              {showLabel ? (
                <span className="min-w-0 truncate">{space.title}</span>
              ) : null}
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      );
    },
    [
      lang,
      pathname,
      resolvedTheme,
      spaceSlug,
      handleExpandedMenuNavigation,
      prefetchNav,
    ],
  );

  const renderRecentSpacesSection = useCallback(
    (mode: 'expanded' | 'collapsed', keyPrefix: string) => {
      return (
        <SidebarGroup
          className={spaceSettingsItem ? 'p-2 pb-4 pt-2' : 'p-2 pb-4'}
        >
          {mode === 'expanded' ? (
            <SidebarGroupLabel className="pointer-events-none">
              {tSpaces('recentlyVisitedSpacesLabel')}
            </SidebarGroupLabel>
          ) : null}
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {recentSpaces.map((space, index) =>
                renderRecentSpaceItem(
                  space,
                  index,
                  mode,
                  `${keyPrefix}-recent`,
                ),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      );
    },
    [recentSpaces, renderRecentSpaceItem, spaceSettingsItem, tSpaces],
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        headers: async (): Promise<Record<string, string>> => {
          let token: string | undefined;
          try {
            token = (await getAccessToken?.()) ?? undefined;
          } catch (error) {
            console.error('[AiLeftPanel] getAccessToken failed for transport', {
              error,
            });
          }
          return token ? { Authorization: `Bearer ${token}` } : {};
        },
        // Per-request body comes from buildMessageOptions — keep transport stable
        // so useChat does not reinitialize when onboarding context updates.
        body: {},
      }),
    [getAccessToken],
  );

  const {
    messages,
    sendMessage,
    stop,
    status,
    error,
    clearError,
    setMessages,
  } = useChat({
    id: spaceChatId,
    transport,
    onError: (chatError) => {
      console.error('[AiLeftPanel][useChat]', chatError);
    },
  });

  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const isStreaming = status === 'streaming' || status === 'submitted';

  useEffect(() => {
    if (isStreaming) hasSeenGenerationRef.current = true;
  }, [isStreaming]);

  const hasUserMessage = useMemo(
    () =>
      (messages as ChatUIMessage[]).some((message) => message.role === 'user'),
    [messages],
  );

  useEffect(() => {
    if (onboardingHandoffHydratedRef.current) return;
    if (!consumeOnboardingOpenAiPanelPending()) return;
    onboardingHandoffHydratedRef.current = true;
    skipNextChatResetRef.current = true;

    const storedMessages = readOnboardingChatMessages();
    const storedContext = readOnboardingConversationContext();
    const postCreateHandoff =
      storedContext && isPostCreateOnboardingPhase(storedContext);
    if (storedContext) {
      setOnboardingContext(storedContext);
    }
    if (storedMessages?.length && !postCreateHandoff) {
      setMessages(
        storedMessages.map((message) => ({
          id: message.id,
          role: message.role,
          parts: message.parts ?? [],
        })) as Parameters<typeof setMessages>[0],
      );
    } else {
      clearOnboardingChatMessages();
      setMessages([]);
    }
    openAiPanel();
    setAiOverlayVisible(false);

    const continuationPrompt = consumeOnboardingContinuationPrompt();
    if (continuationPrompt) {
      pendingSeedPromptRef.current = continuationPrompt;
    }
  }, [openAiPanel, setAiOverlayVisible, setMessages]);

  useEffect(() => {
    const slug = spaceSlug?.trim();
    if (!slug || transferredMobilizedAgentsSlugRef.current === slug) return;
    if (!isPostCreateOnboardingPhase(onboardingContext)) return;
    transferMobilizedAiAgentsToSpace(slug, {
      messages: messages as Array<{
        role: string;
        parts?: Array<{ type: string; text?: string }>;
      }>,
    });
    transferredMobilizedAgentsSlugRef.current = slug;
  }, [messages, onboardingContext, spaceSlug]);

  useEffect(() => {
    const nextSlug = spaceSlug?.trim() || null;
    const previousSlug = lastChatSpaceSlugRef.current;
    if (previousSlug === nextSlug) return;

    if (skipNextChatResetRef.current) {
      skipNextChatResetRef.current = false;
      lastChatSpaceSlugRef.current = nextSlug;
      chatHydratedForSlugRef.current = nextSlug;
      return;
    }

    // Leaving Network AI for a space: keep the planetary discussion for return.
    if (!previousSlug && nextSlug) {
      const networkStored = toStoredOnboardingChatMessages(messagesRef.current);
      if (networkStored.length) {
        saveNetworkAiChatMessages(networkStored);
      }
    }

    if (previousSlug && isSpaceSetupContext(onboardingContext)) {
      const { staleOnboardingContext } = resolveChatTransportBody({
        spaceSlug: nextSlug ?? undefined,
        activeSpaceTitle: activeSpaceName,
        onboardingContext,
        isOnboardingPath,
      });
      if (staleOnboardingContext) {
        clearOnboardingConversationContext();
        setOnboardingContext(undefined);
      }
    }

    if (previousSlug) {
      clearSpaceAiChatMessages(previousSlug);
    }
    chatHydratedForSlugRef.current = null;

    lastChatSpaceSlugRef.current = nextSlug;
    lastMcpNavigationTargetSpaceSlugRef.current = null;
    lastAutoNavigationKeyRef.current = null;
    hasSeenGenerationRef.current = false;
    sealedNavigationKeyRef.current = null;
    stop();
    clearError();

    if (!nextSlug) {
      const stored = readNetworkAiChatMessages();
      if (stored?.length) {
        chatHydratedForSlugRef.current = NETWORK_AI_CHAT_ID;
        setMessages(
          stored.map((message) => ({
            id: message.id,
            role: message.role,
            parts: message.parts ?? [],
          })) as Parameters<typeof setMessages>[0],
        );
      } else {
        setMessages([]);
      }
      return;
    }

    setMessages([]);
  }, [
    activeSpaceName,
    clearError,
    isOnboardingPath,
    onboardingContext,
    setMessages,
    spaceSlug,
    stop,
  ]);

  const applyStoredSpaceChatMessages = useCallback(
    (stored: NonNullable<ReturnType<typeof readSpaceAiChatMessages>>) => {
      setMessages(
        stored.map((message) => ({
          id: message.id,
          role: message.role,
          parts: message.parts ?? [],
        })) as Parameters<typeof setMessages>[0],
      );
    },
    [setMessages],
  );

  /**
   * Overview Ask (`embed="page"`) and the docked left rail are two mounts.
   * Pull shared sessionStorage when this mount is behind (empty, or shorter).
   */
  const syncSpaceChatFromStorage = useCallback(
    (options?: { force?: boolean }) => {
      const slug = spaceSlug?.trim();
      if (!slug || isOnboardingSetup || isStreaming) return false;
      const stored = readSpaceAiChatMessages(slug);
      if (!stored?.length) return false;
      const localCount = messagesRef.current.length;
      if (!options?.force && localCount >= stored.length && localCount > 0) {
        return false;
      }
      if (localCount === stored.length && localCount > 0) {
        const localLast = messagesRef.current[localCount - 1]?.id;
        const storedLast = stored[stored.length - 1]?.id;
        if (localLast && storedLast && localLast === storedLast) return false;
      }
      chatHydratedForSlugRef.current = slug;
      applyStoredSpaceChatMessages(stored);
      return true;
    },
    [applyStoredSpaceChatMessages, isOnboardingSetup, isStreaming, spaceSlug],
  );

  useEffect(() => {
    const slug = spaceSlug?.trim();
    if (!slug || chatHydratedForSlugRef.current === slug) return;

    if (messages.length > 0) {
      chatHydratedForSlugRef.current = slug;
      return;
    }

    chatHydratedForSlugRef.current = slug;

    if (isOnboardingSetup) {
      const storedOnboarding = readOnboardingChatMessages();
      if (storedOnboarding?.length) {
        setMessages(
          storedOnboarding.map((message) => ({
            id: message.id,
            role: message.role,
            parts: message.parts ?? [],
          })) as Parameters<typeof setMessages>[0],
        );
      }
      return;
    }

    const stored = readSpaceAiChatMessages(slug);
    if (stored?.length) {
      applyStoredSpaceChatMessages(stored);
    }
  }, [
    applyStoredSpaceChatMessages,
    isOnboardingSetup,
    messages.length,
    setMessages,
    spaceSlug,
  ]);

  // Docked rail opens after overview Ask already saved the transcript.
  useEffect(() => {
    if (embed === 'page' || !isAiOpen) return;
    syncSpaceChatFromStorage({ force: messagesRef.current.length === 0 });
  }, [embed, isAiOpen, syncSpaceChatFromStorage]);

  // Keep both mounts on the same transcript within this tab.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<SpaceAiChatUpdatedDetail>).detail;
      const slug = spaceSlug?.trim();
      if (!slug || detail?.spaceSlug !== slug) return;
      if (detail.messageCount <= 0) return;
      syncSpaceChatFromStorage();
    };
    window.addEventListener(SPACE_AI_CHAT_UPDATED_EVENT, onUpdated);
    return () => {
      window.removeEventListener(SPACE_AI_CHAT_UPDATED_EVENT, onUpdated);
    };
  }, [spaceSlug, syncSpaceChatFromStorage]);

  // Network AI hydrate (home / messages / wallet / my-spaces / network).
  useEffect(() => {
    if (spaceSlug?.trim()) return;
    if (chatHydratedForSlugRef.current === NETWORK_AI_CHAT_ID) return;

    if (messages.length > 0) {
      chatHydratedForSlugRef.current = NETWORK_AI_CHAT_ID;
      return;
    }

    chatHydratedForSlugRef.current = NETWORK_AI_CHAT_ID;
    const stored = readNetworkAiChatMessages();
    if (stored?.length) {
      setMessages(
        stored.map((message) => ({
          id: message.id,
          role: message.role,
          parts: message.parts ?? [],
        })) as Parameters<typeof setMessages>[0],
      );
    }
  }, [messages.length, setMessages, spaceSlug]);

  useEffect(() => {
    const slug = spaceSlug?.trim();
    if (!slug || !messages.length) return;
    const stored = toStoredOnboardingChatMessages(messages);
    if (isOnboardingSetup) {
      saveOnboardingChatMessages(stored);
      return;
    }
    saveSpaceAiChatMessages(slug, stored);
  }, [isOnboardingSetup, messages, spaceSlug]);

  useEffect(() => {
    if (spaceSlug?.trim() || !messages.length) return;
    saveNetworkAiChatMessages(toStoredOnboardingChatMessages(messages));
  }, [messages, spaceSlug]);

  const buildMessageOptions = useCallback(
    async (contextOverride?: OnboardingConversationContext | undefined) => {
      let token: string | undefined;
      try {
        token = (await getAccessToken?.()) ?? undefined;
      } catch (error) {
        console.error(
          '[AiLeftPanel] getAccessToken failed for message options',
          {
            error,
          },
        );
      }
      const hdrs: Record<string, string> = {};
      if (token) hdrs['Authorization'] = `Bearer ${token}`;
      const activeContext = contextOverride ?? onboardingContext;
      const { body } = resolveChatTransportBody({
        spaceSlug,
        activeSpaceTitle: activeSpaceName,
        onboardingContext: activeContext,
        isOnboardingPath,
        // Member screens read the bubble aloud. Space and interactive create
        // keep the live voice interview path.
        discoveryMode:
          isVoiceInterview && !isMemberAiSurface
            ? 'voice_interview'
            : undefined,
        activeProposalFormSnapshot: readActiveProposalFormSnapshot(pathname),
        locale: lang,
      });
      // Network screens share the member brief. The open tool set answers
      // with hidden tool calls and the bubble stays empty.
      return {
        body: isMemberAiSurface
          ? {
              ...body,
              memberHome: true,
              // Left panel is always network navigation. Home owns the
              // personal proposal/signal queue for every orientation.
              networkOutlook: true,
              memberHomeMemory: {
                ...readHomeChoices(),
                acted: readHomeActed(),
              },
            }
          : body,
        headers: hdrs,
      };
    },
    [
      activeSpaceName,
      getAccessToken,
      isMemberAiSurface,
      isVoiceInterview,
      isOnboardingPath,
      isOnboardingSetup,
      lang,
      onboardingContext,
      pathname,
      spaceSlug,
    ],
  );

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    if (onboardingContext.locale?.trim()) return;
    const next: OnboardingConversationContext = {
      ...onboardingContext,
      locale: lang,
    };
    if (next.locale === onboardingContext.locale) return;
    setOnboardingContext(next);
    saveOnboardingConversationContext(next);
  }, [lang, onboardingContext]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    const { staleOnboardingContext } = resolveChatTransportBody({
      spaceSlug,
      activeSpaceTitle: activeSpaceName,
      onboardingContext,
      isOnboardingPath,
    });
    if (!staleOnboardingContext) return;

    clearOnboardingConversationContext();
    setOnboardingContext(undefined);
  }, [activeSpaceName, isOnboardingPath, onboardingContext, spaceSlug]);

  useEffect(() => {
    const onSeed = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail = event.detail as
        | {
            prompt?: string;
            context?: OnboardingConversationContext;
            attachments?: File[];
          }
        | undefined;
      const prompt = detail?.prompt?.trim();
      const context = detail?.context;
      if (!context || context.mode !== ONBOARDING_SETUP_MODE) return;
      const attachments = Array.isArray(detail?.attachments)
        ? detail.attachments.filter(
            (file): file is File => file instanceof File,
          )
        : [];
      if (!prompt && attachments.length === 0) return;

      dispatchAiOnboardingSeedAck({ stage: 'received' });
      setOnboardingContext(context);
      setInput(prompt ?? '');
      setDraftAttachments(
        attachments.map((file) => ({
          id:
            typeof globalThis.crypto?.randomUUID === 'function'
              ? globalThis.crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file,
          kind: file.type.startsWith('image/')
            ? 'image'
            : file.type.startsWith('video/')
            ? 'video'
            : file.type.startsWith('audio/')
            ? 'audio'
            : 'file',
          previewUrl: URL.createObjectURL(file),
          spoiler: false,
        })),
      );
      pendingSeedPromptRef.current = prompt ?? null;
      pendingSeedAttachmentsRef.current = attachments;
      openAiPanel();
      setAiOverlayVisible(false);
    };
    window.addEventListener(AI_ONBOARDING_SEED_EVENT, onSeed as EventListener);
    return () => {
      window.removeEventListener(
        AI_ONBOARDING_SEED_EVENT,
        onSeed as EventListener,
      );
    };
  }, [openAiPanel, setAiOverlayVisible]);

  useEffect(() => {
    if (pendingSeedPromptRef.current == null) return;
    if (isStreaming) return;
    if (blockSpaceAiForInteraction) return;
    if (isAuthenticated && !jwt) return;
    const seededPrompt = pendingSeedPromptRef.current ?? '';
    const seededAttachments = pendingSeedAttachmentsRef.current;
    if (!seededPrompt.trim() && seededAttachments.length === 0) {
      pendingSeedPromptRef.current = null;
      pendingSeedAttachmentsRef.current = [];
      return;
    }
    pendingSeedPromptRef.current = null;
    pendingSeedAttachmentsRef.current = [];

    void (async () => {
      try {
        dispatchAiOnboardingSeedAck({ stage: 'sending' });
        clearError();
        const options = await buildMessageOptions();
        const attachmentParts =
          seededAttachments.length > 0
            ? await convertFilesToParts(seededAttachments, {
                authorizationToken: jwt ?? undefined,
              })
            : [];
        const textParts = seededPrompt.trim()
          ? [{ type: 'text' as const, text: seededPrompt }]
          : [];
        await sendMessage(
          { role: 'user', parts: [...textParts, ...attachmentParts] },
          options,
        );
        // Handoff is successful once the request is accepted/submitted.
        // Do not block onboarding hero feedback on full model completion.
        dispatchAiOnboardingSeedAck({ ok: true, stage: 'sent' });
        setInput('');
        setDraftAttachments([]);
      } catch (seedError) {
        console.error('[AiLeftPanel] onboarding seed send failed:', seedError);
        setInput(seededPrompt);
        setDraftAttachments(
          seededAttachments.map((file) => ({
            id:
              typeof globalThis.crypto?.randomUUID === 'function'
                ? globalThis.crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            file,
            kind: file.type.startsWith('image/')
              ? 'image'
              : file.type.startsWith('video/')
              ? 'video'
              : file.type.startsWith('audio/')
              ? 'audio'
              : 'file',
            previewUrl: URL.createObjectURL(file),
            spoiler: false,
          })),
        );
        dispatchAiOnboardingSeedAck({
          ok: false,
          stage: 'error',
          reason: 'send_failed',
        });
      }
    })();
  }, [
    blockSpaceAiForInteraction,
    buildMessageOptions,
    clearError,
    isAuthenticated,
    isStreaming,
    jwt,
    sendMessage,
  ]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;

    const latestCreatedSpaceSlug = [...messages]
      .reverse()
      .flatMap((message) => message.parts ?? [])
      .find((part) => {
        if (part.type !== 'tool-create_space_from_onboarding') {
          return false;
        }
        const toolPart = part as {
          state?: string;
          output?: { ok?: boolean; space?: { slug?: string } };
        };
        return (
          toolPart.state === 'output-available' &&
          toolPart.output?.ok === true &&
          typeof toolPart.output?.space?.slug === 'string' &&
          toolPart.output.space.slug.length > 0
        );
      }) as
      | {
          output?: { space?: { slug?: string } };
        }
      | undefined;

    const createdSlug = latestCreatedSpaceSlug?.output?.space?.slug?.trim();
    if (!createdSlug) return;
    if (
      isPostCreateOnboardingPhase(onboardingContext) &&
      (onboardingContext.createdSpaceSlug?.trim() === createdSlug ||
        spaceSlug?.trim() === createdSlug)
    ) {
      lastAutoTransitionSpaceSlugRef.current = createdSlug;
      return;
    }
    if (lastAutoTransitionSpaceSlugRef.current === createdSlug) return;
    lastAutoTransitionSpaceSlugRef.current = createdSlug;
    completeOnboardingWalletHandoff(createdSlug);

    const handoff = preparePostRootOnboardingHandoff(
      onboardingContext,
      messages,
      createdSlug,
    );
    clearOnboardingChatMessages();
    setMessages([]);
    setOnboardingContext(handoff.context);
    saveOnboardingConversationContext(handoff.context);
    transferMobilizedAiAgentsToSpace(createdSlug, {
      messages: messages as Array<{
        role: string;
        parts?: Array<{ type: string; text?: string }>;
      }>,
    });
    transferredMobilizedAgentsSlugRef.current = createdSlug;
    openAiPanel();
    setAiOverlayVisible(false);
    const continuationPrompt = handoff.continuationPrompt;
    if (continuationPrompt) {
      pendingSeedPromptRef.current = continuationPrompt;
    }
    router.push(
      getPostOnboardingLandingPath(
        lang,
        createdSlug,
        onboardingContext.setupJourney,
      ),
    );
  }, [
    completeOnboardingWalletHandoff,
    lang,
    messages,
    onboardingContext,
    openAiPanel,
    router,
    setAiOverlayVisible,
    setMessages,
    spaceSlug,
  ]);

  useEffect(() => {
    const onProposalCreatePath = isProposalCreateFormPath(pathname);

    if (wasOnProposalCreatePathRef.current && !onProposalCreatePath) {
      const aiOpenedProposal =
        typeof window !== 'undefined' &&
        (sessionStorage.getItem(PROPOSAL_AI_WALKTHROUGH_KEY) === 'true' ||
          Boolean(lastAutoNavigationKeyRef.current));
      if (aiOpenedProposal) {
        markGovernancePrepareNavigationKeysStale(
          collectGovernancePrepareNavigationKeys(messagesRef.current),
        );
      }
    }

    wasOnProposalCreatePathRef.current = onProposalCreatePath;

    if (onProposalCreatePath && isProposalAiWalkthroughActive()) {
      openAiPanel();
    }

    if (onProposalCreatePath && consumeKeepAiPanelOpen()) {
      openAiPanel();
      setAiOverlayVisible(false);
    }
  }, [openAiPanel, pathname, setAiOverlayVisible]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPublished = () => {
      markGovernancePrepareNavigationKeysStale(
        collectGovernancePrepareNavigationKeys(messagesRef.current),
      );
    };
    window.addEventListener(GOVERNANCE_PROPOSAL_PUBLISHED_EVENT, onPublished);
    return () =>
      window.removeEventListener(
        GOVERNANCE_PROPOSAL_PUBLISHED_EVENT,
        onPublished,
      );
  }, []);

  const applyPrepareGovernanceUpdate = useCallback(
    (prepareUpdate: AiPanelNavigationTarget) => {
      if (!prepareUpdate.resubmitPayload) return;
      if (isGovernancePrepareNavigationStale(prepareUpdate.key)) return;

      writeGovernanceProposalResubmitPayload(prepareUpdate.resubmitPayload);
      enableProposalAiWalkthrough();

      if (prepareUpdate.proposalType) {
        mergeActiveGovernanceProposalFromPrepareOutput({
          proposalType: prepareUpdate.proposalType,
          resubmitPayload: prepareUpdate.resubmitPayload,
          spaceSlug:
            getDhoSpaceSlugFromPathname(prepareUpdate.href) ??
            spaceSlug ??
            undefined,
        });
      }

      writeProposalFormFocusIfChanged({
        focusField: prepareUpdate.focusField,
        focusSection: prepareUpdate.focusSection,
      });

      markKeepAiPanelOpen();
      openAiPanel();
      setAiOverlayVisible(false);
    },
    [openAiPanel, setAiOverlayVisible, spaceSlug],
  );

  useEffect(() => {
    const prepareUpdate = findLatestPrepareGovernanceProposalUpdate(messages);
    if (!prepareUpdate?.resubmitPayload) return;
    if (isGovernancePrepareNavigationStale(prepareUpdate.key)) return;
    if (!hasSeenGenerationRef.current) {
      sealedNavigationKeyRef.current = prepareUpdate.key;
      lastPrepareGovernanceResubmitKeyRef.current = prepareUpdate.key;
      return;
    }
    if (sealedNavigationKeyRef.current === prepareUpdate.key) return;
    if (lastPrepareGovernanceResubmitKeyRef.current === prepareUpdate.key) {
      return;
    }

    lastPrepareGovernanceResubmitKeyRef.current = prepareUpdate.key;
    applyPrepareGovernanceUpdate(prepareUpdate);

    const href = prepareUpdate.href;
    if (!href) return;

    const alreadyOnTarget =
      !prepareUpdate.coherenceChat &&
      !/[?&]signal=/.test(href) &&
      isSameAppPath(href, pathname);
    if (alreadyOnTarget) return;
    if (lastAutoNavigationKeyRef.current === prepareUpdate.key) return;
    if (shouldSkipStaleOverviewAutoNavigation(pathname, href)) return;

    lastAutoNavigationKeyRef.current = prepareUpdate.key;
    markKeepAiPanelOpen();
    lastMcpNavigationTargetSpaceSlugRef.current =
      getDhoSpaceSlugFromPathname(href) ?? null;
    router.push(href);
  }, [applyPrepareGovernanceUpdate, messages, pathname, router]);

  useEffect(() => {
    const navigationTarget = findLatestAiPanelNavigationTarget(messages, [
      'mcp_navigation',
      'create_human_chat_message',
      'create_space_signal_by_slug',
      'relay_ecosystem_signal',
      'summarize_space_discussion_by_slug',
      'ingest_space_call_artifacts',
    ]);
    const href = navigationTarget?.href;
    if (!href) return;
    const navigationKey = navigationTarget.key;
    if (!hasSeenGenerationRef.current) {
      sealedNavigationKeyRef.current = navigationKey;
      return;
    }
    if (sealedNavigationKeyRef.current === navigationKey) return;

    const allowWhileStreaming =
      navigationTarget &&
      IMMEDIATE_AUTO_NAVIGATION_TOOLS.has(navigationTarget.toolName);
    if (
      (status === 'streaming' || status === 'submitted') &&
      !allowWhileStreaming
    ) {
      return;
    }

    const currentSearch =
      typeof window !== 'undefined' ? window.location.search : '';
    const isSignalCreateNavigation =
      navigationTarget.toolName === 'create_space_signal_by_slug' ||
      navigationTarget.toolName === 'relay_ecosystem_signal';

    if (isAtNavigationTarget(href, pathname, currentSearch)) {
      if (
        isSignalCreateNavigation &&
        navigationTarget.openHumanChat &&
        navigationTarget.coherenceChat &&
        lastAutoNavigationKeyRef.current !== navigationKey
      ) {
        lastAutoNavigationKeyRef.current = navigationKey;
        openCoherenceChat(
          navigationTarget.coherenceChat.roomId,
          navigationTarget.coherenceChat.title,
          navigationTarget.coherenceChat.slug,
        );
        openHumanChatPanel();
      }
      return;
    }

    if (navigationTarget.resubmitPayload) {
      writeGovernanceProposalResubmitPayload(navigationTarget.resubmitPayload);
    }

    if (lastAutoNavigationKeyRef.current === navigationKey) return;

    if (shouldSkipStaleOverviewAutoNavigation(pathname, href)) return;
    lastAutoNavigationKeyRef.current = navigationKey;

    const openInNewTab = navigationTarget.openInNewTab === true;
    const isExternal = /^https?:\/\//i.test(href);
    if (openInNewTab || isExternal) {
      window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }

    lastMcpNavigationTargetSpaceSlugRef.current =
      getDhoSpaceSlugFromPathname(href) ?? null;
    openAiPanel();
    setAiOverlayVisible(false);

    if (navigationTarget.openHumanChat) {
      if (navigationTarget.coherenceChat) {
        openCoherenceChat(
          navigationTarget.coherenceChat.roomId,
          navigationTarget.coherenceChat.title,
          navigationTarget.coherenceChat.slug,
        );
      }
      openHumanChatPanel();
    }

    if (isSignalCreateNavigation) {
      const targetSpaceSlug = getDhoSpaceSlugFromPathname(href);
      if (targetSpaceSlug) {
        void mutate(
          (key) =>
            Array.isArray(key) &&
            key[0] === COHERENCES_SWR_KEY &&
            key[1] === targetSpaceSlug,
        );
      }
    }

    router.push(href);
  }, [
    messages,
    openAiPanel,
    openCoherenceChat,
    openHumanChatPanel,
    pathname,
    router,
    setAiOverlayVisible,
    status,
  ]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    const slug =
      typeof walletCreatedSpace?.slug === 'string'
        ? walletCreatedSpace.slug.trim()
        : '';
    if (!slug) return;
    if (nestedWalletCreateSlugsRef.current.has(slug)) {
      // Nested space: the root and the conversation stay as they are.
      lastAutoTransitionSpaceSlugRef.current = slug;
      return;
    }
    if (
      isPostCreateOnboardingPhase(onboardingContext) &&
      (onboardingContext.createdSpaceSlug?.trim() === slug ||
        spaceSlug?.trim() === slug)
    ) {
      lastAutoTransitionSpaceSlugRef.current = slug;
      return;
    }
    if (lastAutoTransitionSpaceSlugRef.current === slug) return;
    lastAutoTransitionSpaceSlugRef.current = slug;
    completeOnboardingWalletHandoff(slug);
    clearOnboardingChatMessages();
    setMessages([]);
    const handoff = preparePostRootOnboardingHandoff(
      onboardingContext,
      messages,
      slug,
    );
    setOnboardingContext(handoff.context);
    saveOnboardingConversationContext(handoff.context);
    transferMobilizedAiAgentsToSpace(slug, {
      messages: messages as Array<{
        role: string;
        parts?: Array<{ type: string; text?: string }>;
      }>,
    });
    transferredMobilizedAgentsSlugRef.current = slug;
    openAiPanel();
    setAiOverlayVisible(false);
    const continuationPrompt = handoff.continuationPrompt;
    if (continuationPrompt) {
      pendingSeedPromptRef.current = continuationPrompt;
    }
    router.push(
      getPostOnboardingLandingPath(lang, slug, onboardingContext.setupJourney),
    );
  }, [
    completeOnboardingWalletHandoff,
    lang,
    onboardingContext,
    openAiPanel,
    router,
    setAiOverlayVisible,
    setMessages,
    spaceSlug,
    walletCreatedSpace?.slug,
  ]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    const resolved = extractOnboardingVisualAssetsFromMessages(messages);
    if (!resolved) return;
    if (
      onboardingContext.visualAssets?.logoUrl === resolved.logoUrl &&
      onboardingContext.visualAssets?.leadImageUrl === resolved.leadImageUrl
    ) {
      return;
    }
    const nextContext: OnboardingConversationContext = {
      ...onboardingContext,
      visualAssets: resolved,
    };
    setOnboardingContext(nextContext);
    saveOnboardingConversationContext(nextContext);
  }, [messages, onboardingContext]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    const synced = syncEcosystemBlueprintInContext(onboardingContext, messages);
    if (!synced) return;
    setOnboardingContext(synced);
    saveOnboardingConversationContext(synced);
  }, [messages, onboardingContext]);

  useEffect(() => {
    if (!isSpaceSetupContext(onboardingContext)) return;
    if (aiWalletCreateInFlightRef.current) return;

    const latestWalletCreatePayload = [...messages]
      .reverse()
      .flatMap((message) =>
        (message.parts ?? []).map((part, index) => ({
          messageId: message.id,
          index,
          part,
        })),
      )
      .find(({ part }) => {
        if (typeof part.type !== 'string' || !part.type.startsWith('tool-')) {
          return false;
        }
        if (part.type !== 'tool-create_space_from_onboarding') {
          return false;
        }
        const toolPart = part as {
          state?: string;
          output?: {
            ok?: boolean;
            requires_wallet_signature?: boolean;
            create_payload?: Record<string, unknown>;
          };
        };
        return (
          toolPart.state === 'output-available' &&
          toolPart.output?.ok === true &&
          toolPart.output?.requires_wallet_signature === true &&
          typeof toolPart.output?.create_payload === 'object'
        );
      }) as
      | {
          messageId?: string;
          index?: number;
          part?: {
            output?: {
              create_payload?: {
                title?: string;
                description?: string;
                slug?: string;
                parent_id?: number | null;
                flags?: string[];
                links?: string[];
                categories?: string[];
                lead_image_url?: string | null;
                logo_url?: string | null;
                ecosystem_logo_light_url?: string | null;
                ecosystem_logo_dark_url?: string | null;
              };
            };
          };
        }
      | undefined;

    const payloadKey = latestWalletCreatePayload
      ? `${latestWalletCreatePayload.messageId ?? 'm'}:${
          latestWalletCreatePayload.index ?? 0
        }`
      : null;
    if (payloadKey && handledWalletPayloadKeyRef.current === payloadKey) return;
    if (payloadKey && isOnboardingWalletHandoffPayloadHandled(payloadKey)) {
      handledWalletPayloadKeyRef.current = payloadKey;
      return;
    }
    const payload = mergeVisualAssetsIntoCreatePayload(
      (latestWalletCreatePayload?.part?.output?.create_payload ?? {}) as Record<
        string,
        unknown
      >,
      messages,
      onboardingContext.visualAssets,
    );
    if (!payload?.title || !payload.description) return;
    const payloadSlug =
      typeof payload.slug === 'string' ? payload.slug.trim() : '';
    const payloadParentId =
      typeof payload.parent_id === 'number' ? payload.parent_id : null;
    const rootSlug = onboardingContext.createdSpaceSlug?.trim();
    const isDuplicateRootAttempt =
      !payloadParentId &&
      payloadSlug &&
      (payloadSlug === spaceSlug?.trim() ||
        payloadSlug === rootSlug ||
        payloadSlug === walletCreatedSpace?.slug?.trim() ||
        isOnboardingWalletHandoffSlugComplete(payloadSlug));
    if (isDuplicateRootAttempt) {
      if (payloadKey) {
        handledWalletPayloadKeyRef.current = payloadKey;
        markOnboardingWalletHandoffPayloadHandled(payloadKey);
      }
      return;
    }
    const normalizedTitle =
      typeof payload.title === 'string' ? payload.title.trim() : '';
    const normalizedDescription =
      typeof payload.description === 'string' ? payload.description.trim() : '';
    if (!normalizedTitle || !normalizedDescription) return;
    const logoUrl =
      typeof payload.logo_url === 'string' ? payload.logo_url.trim() : '';
    const leadImageUrl =
      typeof payload.lead_image_url === 'string'
        ? payload.lead_image_url.trim()
        : '';
    if (!logoUrl || !leadImageUrl) {
      console.warn(
        '[AiLeftPanel] Skipping wallet create — logo and banner URLs are required.',
        { title: payload.title },
      );
      return;
    }
    const normalizedFlags: SpaceFlags[] = Array.isArray(payload.flags)
      ? (payload.flags as SpaceFlags[])
      : [];
    const normalizedCategories: Category[] = Array.isArray(payload.categories)
      ? (payload.categories as Category[])
      : [];

    if (onboardingContext) {
      const executeContext: OnboardingConversationContext = {
        ...onboardingContext,
        setupPhase: 'execute',
      };
      setOnboardingContext(executeContext);
      saveOnboardingConversationContext(executeContext);
    }

    const isNestedCreate = payloadParentId != null;
    const createScope = walletCreateScope(spaceChatId, rootSlug);
    if (isNestedCreate && payloadSlug) {
      nestedWalletCreateSlugsRef.current.add(payloadSlug);
    }
    walletCreateAttemptIdRef.current += 1;
    const attemptId = walletCreateAttemptIdRef.current;
    setWalletCreateAttempt({
      id: attemptId,
      scope: createScope,
      nestedFailed: false,
    });

    aiWalletCreateInFlightRef.current = true;
    void (async () => {
      try {
        await createSpaceWithWalletFlow({
          title: normalizedTitle,
          description: normalizedDescription,
          slug: typeof payload.slug === 'string' ? payload.slug : '',
          parentId:
            typeof payload.parent_id === 'number' ? payload.parent_id : null,
          flags: normalizedFlags,
          links: Array.isArray(payload.links) ? payload.links : [],
          categories: normalizedCategories,
          logoUrl,
          leadImage: leadImageUrl,
          ...(typeof payload.ecosystem_logo_light_url === 'string'
            ? { ecosystemLogoUrlLight: payload.ecosystem_logo_light_url }
            : {}),
          ...(typeof payload.ecosystem_logo_dark_url === 'string'
            ? { ecosystemLogoUrlDark: payload.ecosystem_logo_dark_url }
            : {}),
          ...onboardingLocationFromCreatePayload(payload),
          ...onboardingTransparencyFromCreatePayload(payload),
          ...onboardingJoinMethodFromCreatePayload(payload),
        });
        if (payloadKey) {
          handledWalletPayloadKeyRef.current = payloadKey;
          markOnboardingWalletHandoffPayloadHandled(payloadKey);
        }
        if (payloadSlug) {
          completeOnboardingWalletHandoff(payloadSlug);
        }
        if (isNestedCreate && payloadSlug) {
          setOnboardingContext((current) => {
            // Only the context that started this create may record it.
            if (!current || current.createdSpaceSlug?.trim() !== rootSlug) {
              return current;
            }
            const next = markEcosystemBlueprintNodeCreated(current, {
              slug: payloadSlug,
              title: normalizedTitle,
            });
            if (!next) return current;
            saveOnboardingConversationContext(next);
            return next;
          });
        }
      } catch (walletFlowError) {
        if (isNestedCreate) {
          // The orchestrator can throw without filling its error list (for
          // example when the receipt has no SpaceCreated event).
          // The technical detail stays in the log below.
          setWalletCreateAttempt((current) =>
            current?.id === attemptId
              ? { ...current, nestedFailed: true }
              : current,
          );
        }
        console.error(
          '[AiLeftPanel] wallet-based onboarding space creation failed:',
          walletFlowError,
        );
      } finally {
        aiWalletCreateInFlightRef.current = false;
      }
    })();
  }, [
    completeOnboardingWalletHandoff,
    createSpaceWithWalletFlow,
    messages,
    onboardingContext,
    spaceChatId,
    spaceSlug,
    walletCreatedSpace?.slug,
  ]);

  useEffect(() => {
    if (aiWalletProposalInFlightRef.current) return;
    // Post-create governance (voting/entry method) uses Agreements Publish — not in-chat wallet signing.
    if (isPostCreateOnboardingPhase(onboardingContext)) {
      return;
    }

    const latestWalletProposalPayload = [...messages]
      .reverse()
      .flatMap((message) =>
        (message.parts ?? []).map((part, index) => ({
          messageId: message.id,
          index,
          part,
        })),
      )
      .find(({ part }) => {
        if (typeof part.type !== 'string' || !part.type.startsWith('tool-')) {
          return false;
        }
        if (part.type !== 'tool-create_space_setup_proposal') {
          return false;
        }
        const toolPart = part as {
          state?: string;
          output?: {
            ok?: boolean;
            requires_wallet_signature?: boolean;
            create_payload?: Record<string, unknown>;
          };
        };
        return (
          toolPart.state === 'output-available' &&
          toolPart.output?.ok === true &&
          toolPart.output?.requires_wallet_signature === true &&
          typeof toolPart.output?.create_payload === 'object'
        );
      }) as
      | {
          messageId?: string;
          index?: number;
          part?: {
            output?: {
              create_payload?: {
                title?: string;
                description?: string;
                space_id?: number;
                web3_space_id?: number;
                creator_id?: number;
                label?: string;
              };
            };
          };
        }
      | undefined;

    const payloadKey = latestWalletProposalPayload
      ? `${latestWalletProposalPayload.messageId ?? 'm'}:${
          latestWalletProposalPayload.index ?? 0
        }`
      : null;
    if (
      payloadKey &&
      handledWalletProposalPayloadKeyRef.current === payloadKey
    ) {
      return;
    }
    const payload = latestWalletProposalPayload?.part?.output?.create_payload;
    if (
      !payload?.title ||
      !payload.description ||
      typeof payload.space_id !== 'number' ||
      typeof payload.web3_space_id !== 'number' ||
      typeof payload.creator_id !== 'number'
    ) {
      return;
    }
    if (payloadKey) handledWalletProposalPayloadKeyRef.current = payloadKey;

    aiWalletProposalInFlightRef.current = true;
    void (async () => {
      try {
        await createAgreementWithWalletFlow({
          title: payload.title!.trim(),
          description: payload.description!.trim(),
          spaceId: payload.space_id!,
          creatorId: payload.creator_id!,
          label: payload.label ?? 'space setup',
          web3SpaceId: payload.web3_space_id!,
        });
      } catch (walletFlowError) {
        console.error(
          '[AiLeftPanel] wallet-based proposal creation failed:',
          walletFlowError,
        );
      } finally {
        aiWalletProposalInFlightRef.current = false;
      }
    })();
  }, [createAgreementWithWalletFlow, messages, onboardingContext]);

  useEffect(() => {
    if (
      blockSpaceAiForInteraction ||
      !error ||
      status !== 'error' ||
      autoRetryingRef.current
    ) {
      return;
    }

    const errorMessage =
      error instanceof Error ? error.message.toLowerCase() : String(error);
    const looksLikeTransientNetworkError =
      errorMessage.includes('network') ||
      errorMessage.includes('fetch failed') ||
      errorMessage.includes('err_network_changed');
    if (!looksLikeTransientNetworkError) return;

    const lastUserMessage = [...messages]
      .reverse()
      .find((message) => message.role === 'user');
    const retryKey = lastUserMessage?.id ?? `fallback-${messages.length}`;

    if (lastAutoRetriedMessageIdRef.current === retryKey) return;
    lastAutoRetriedMessageIdRef.current = retryKey;
    autoRetryingRef.current = true;

    void (async () => {
      try {
        clearError();
        const options = await buildMessageOptions();
        await sendMessage(undefined, options);
      } catch (retryError) {
        console.error('[AiLeftPanel] automatic chat retry failed:', retryError);
      } finally {
        autoRetryingRef.current = false;
      }
    })();
  }, [
    blockSpaceAiForInteraction,
    buildMessageOptions,
    clearError,
    error,
    messages,
    sendMessage,
    status,
  ]);

  useEffect(() => {
    if (blockSpaceAiForInteraction) {
      clearError();
    }
    // clearError identity from useChat is unstable — only react to block toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [blockSpaceAiForInteraction]);

  const handleSend = useCallback(async () => {
    if (blockSpaceAiForInteraction) return;
    if ((!input.trim() && draftAttachments.length === 0) || isStreaming) return;
    const text = input;
    const attachments = [...draftAttachments];
    let assistantText = '';
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      assistantText = extractAssistantTextFromMessage(
        messages[i] as ChatUIMessage,
      );
      if (assistantText) break;
    }
    if (
      text.trim() &&
      (await openVotingMethodFromChatRef.current(text.trim(), assistantText))
    ) {
      setInput('');
      setDraftAttachments([]);
      return;
    }
    setInput('');
    setDraftAttachments([]);
    try {
      clearError();
      const nextContext = resolveSetupContextForUserMessage(
        text,
        onboardingContext,
        lang,
      );
      const options = await buildMessageOptions(nextContext);
      let attachmentParts: Array<
        | { type: 'text'; text: string }
        | { type: 'file'; mediaType: string; url: string }
      > = [];
      if (
        attachments.length > 0 &&
        activeSpaceChatRoomId &&
        matrix.isMatrixAvailable &&
        matrix.isAuthenticated
      ) {
        const joinedRoomId = await matrix.joinRoom(activeSpaceChatRoomId);
        await matrix.sendMessage({
          roomId: joinedRoomId,
          message: text.trim(),
          attachments: attachments.map((att) => ({
            file: att.file,
            kind:
              att.kind === 'image'
                ? 'image'
                : att.kind === 'audio'
                ? 'audio'
                : 'file',
            spoiler: att.spoiler,
          })),
        });
        attachmentParts = [
          {
            type: 'text',
            text: `Uploaded files: ${attachments
              .map((att) => att.file.name)
              .join(', ')}`,
          },
        ];
      } else if (attachments.length > 0) {
        attachmentParts = await convertFilesToParts(
          attachments.map((att) => att.file),
          { authorizationToken: jwt ?? undefined },
        );
      }
      const textParts = text.trim() ? [{ type: 'text' as const, text }] : [];
      if (spaceSlug && text.trim()) {
        recordMobilizedAiAgentsForQuestion(spaceSlug, text.trim());
      }
      if (DEBUG)
        console.log('[AiLeftPanel] sendMessage', {
          text,
          attachmentCount: attachments.length,
          spaceSlug,
          persistedToMatrix: Boolean(
            attachments.length &&
              activeSpaceChatRoomId &&
              matrix.isMatrixAvailable &&
              matrix.isAuthenticated,
          ),
        });
      await sendMessage(
        { role: 'user', parts: [...textParts, ...attachmentParts] },
        options,
      );
      if (nextContext && nextContext !== onboardingContext) {
        setOnboardingContext(nextContext);
        saveOnboardingConversationContext(nextContext);
      }
      for (const att of attachments) {
        if (att.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(att.previewUrl);
        }
      }
    } catch (err) {
      console.error('[AiLeftPanel] sendMessage error:', err);
      setInput(text);
      setDraftAttachments(attachments);
    }
  }, [
    input,
    draftAttachments,
    isStreaming,
    sendMessage,
    buildMessageOptions,
    clearError,
    activeSpaceChatRoomId,
    matrix,
    onboardingContext,
    blockSpaceAiForInteraction,
    lang,
    messages,
  ]);

  const handleStop = useCallback(() => {
    void stop();
  }, [stop]);

  useEffect(() => {
    return () => {
      for (const att of draftAttachmentsRef.current) {
        if (att.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(att.previewUrl);
        }
      }
    };
  }, []);

  const handleSuggestionSelect = useCallback(
    async (text: string) => {
      if (blockSpaceAiForInteraction) return;
      try {
        clearError();
        if (spaceSlug && text.trim()) {
          recordMobilizedAiAgentsForQuestion(spaceSlug, text.trim());
        }
        const nextContext = resolveSetupContextForUserMessage(
          text,
          onboardingContext,
          lang,
        );
        const options = await buildMessageOptions(nextContext);
        if (DEBUG)
          console.log('[AiLeftPanel] suggestion selected', {
            text,
            spaceSlug,
          });
        await sendMessage(
          { role: 'user', parts: [{ type: 'text', text }] },
          options,
        );
        if (nextContext && nextContext !== onboardingContext) {
          setOnboardingContext(nextContext);
          saveOnboardingConversationContext(nextContext);
        }
      } catch (err) {
        console.error('[AiLeftPanel] suggestion sendMessage error:', err);
      }
    },
    [
      blockSpaceAiForInteraction,
      sendMessage,
      buildMessageOptions,
      clearError,
      lang,
      onboardingContext,
      spaceSlug,
    ],
  );

  const handleActionReplySelect = useCallback(
    async (text: string) => {
      if (blockSpaceAiForInteraction) return;
      try {
        clearError();
        const nextContext = resolveSetupContextForUserMessage(
          text,
          onboardingContext,
          lang,
        );
        const options = await buildMessageOptions(nextContext);
        await sendMessage(
          { role: 'user', parts: [{ type: 'text', text }] },
          options,
        );
        if (nextContext && nextContext !== onboardingContext) {
          setOnboardingContext(nextContext);
          saveOnboardingConversationContext(nextContext);
        }
      } catch (err) {
        console.error('[AiLeftPanel] action reply sendMessage error:', err);
      }
    },
    [
      blockSpaceAiForInteraction,
      buildMessageOptions,
      clearError,
      lang,
      onboardingContext,
      sendMessage,
    ],
  );

  const sendOnboardingLocationMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext(nextContext);
      saveOnboardingConversationContext(nextContext);
    },
    [buildMessageOptions, sendMessage],
  );

  const onboardingLocationMessageLabels = useMemo(
    () => ({
      withLabel: (label: string) =>
        t('onboardingLocationSetWithLabel', { label }),
      withCoordinates: (latitude: number, longitude: number) =>
        t('onboardingLocationSetWithCoordinates', { latitude, longitude }),
      fallback: t('onboardingLocationSetFallback'),
    }),
    [t],
  );

  const handleOnboardingLocationConfirm = useCallback(
    async (value: SpaceLocationValue) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingLocationSubmitMessage(
          value,
          onboardingLocationMessageLabels,
        );
        const nextContext = applyOnboardingLocationToContext(
          baseContext,
          onboardingSpaceLocationFromPicker(value),
          message,
        );
        await sendOnboardingLocationMessage(message, nextContext);
      } catch (err) {
        console.error('[AiLeftPanel] location confirm sendMessage error:', err);
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingLocationMessageLabels,
      sendOnboardingLocationMessage,
    ],
  );

  const handleOnboardingLocationSkip = useCallback(async () => {
    if (isStreaming) return;
    try {
      clearError();
      const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
      const message = t('onboardingLocationSkipMessage');
      const nextContext = applyOnboardingLocationToContext(
        baseContext,
        skippedOnboardingSpaceLocation(),
        message,
      );
      await sendOnboardingLocationMessage(message, nextContext);
    } catch (err) {
      console.error('[AiLeftPanel] location skip sendMessage error:', err);
    }
  }, [
    clearError,
    isStreaming,
    lang,
    onboardingContext,
    sendOnboardingLocationMessage,
    t,
  ]);

  const sendOnboardingActivationMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext(nextContext);
      saveOnboardingConversationContext(nextContext);
    },
    [buildMessageOptions, sendMessage],
  );

  const sendOnboardingSetupJourneyMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext(nextContext);
      saveOnboardingConversationContext(nextContext);
    },
    [buildMessageOptions, sendMessage],
  );

  const onboardingSetupJourneyMessageLabels = useMemo(
    () => getOnboardingSetupJourneySubmitLabels(lang),
    [lang],
  );

  const handleOnboardingSetupJourneySelect = useCallback(
    async (journey: OnboardingSetupJourney, submitLabel: string) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message =
          submitLabel.trim() ||
          formatOnboardingSetupJourneySubmitMessage(
            journey,
            onboardingSetupJourneyMessageLabels,
          );
        const nextContext = applyOnboardingSetupJourneyToContext(
          baseContext,
          journey,
          message,
        );
        await sendOnboardingSetupJourneyMessage(message, nextContext);
      } catch (err) {
        console.error(
          '[AiLeftPanel] setup journey select sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingSetupJourneyMessageLabels,
      sendOnboardingSetupJourneyMessage,
    ],
  );

  const onboardingActivationMessageLabels = useMemo(
    () => ({
      sandbox: t('onboardingActivationSetSandbox'),
      pilot: t('onboardingActivationSetPilot'),
      deployment: t('onboardingActivationSetDeployment'),
    }),
    [t],
  );

  const handleOnboardingActivationSelect = useCallback(
    async (method: OnboardingActivationMethod) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingActivationSubmitMessage(
          method,
          onboardingActivationMessageLabels,
        );
        const nextContext = applyOnboardingActivationToContext(
          baseContext,
          method,
          message,
        );
        await sendOnboardingActivationMessage(message, nextContext);
      } catch (err) {
        console.error(
          '[AiLeftPanel] activation select sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingActivationMessageLabels,
      onboardingContext,
      sendOnboardingActivationMessage,
    ],
  );

  const sendOnboardingTransparencyMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext(nextContext);
      saveOnboardingConversationContext(nextContext);
    },
    [buildMessageOptions, sendMessage],
  );

  const onboardingTransparencyMessageLabels = useMemo(
    (): OnboardingTransparencyMessageLabels => ({
      levelPublic: t('onboardingTransparencyLevelPublic'),
      levelNetwork: t('onboardingTransparencyLevelNetwork'),
      levelOrganisation: t('onboardingTransparencyLevelOrganisation'),
      levelSpace: t('onboardingTransparencyLevelSpace'),
      summary: (discoverability: string, access: string) =>
        t('onboardingTransparencySetSummary', { discoverability, access }),
      discoverabilitySummary: (discoverability: string) =>
        t('onboardingTransparencyDiscoverabilitySetSummary', {
          discoverability,
        }),
    }),
    [t],
  );

  const handleOnboardingDiscoverabilityConfirm = useCallback(
    async (level: OnboardingTransparencyMatrix['discoverability']) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingDiscoverabilitySubmitMessage(
          level,
          onboardingTransparencyMessageLabels,
        );
        const nextContext = applyOnboardingDiscoverabilityToContext(
          baseContext,
          level,
          message,
        );
        await sendOnboardingTransparencyMessage(message, nextContext);
      } catch (err) {
        console.error(
          '[AiLeftPanel] discoverability confirm sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingTransparencyMessageLabels,
      sendOnboardingTransparencyMessage,
    ],
  );

  const handleOnboardingTransparencyConfirm = useCallback(
    async (matrix: OnboardingTransparencyMatrix) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingTransparencySubmitMessage(
          matrix,
          onboardingTransparencyMessageLabels,
        );
        const nextContext = applyOnboardingTransparencyToContext(
          baseContext,
          matrix,
          message,
        );
        await sendOnboardingTransparencyMessage(message, nextContext);
      } catch (err) {
        console.error(
          '[AiLeftPanel] transparency confirm sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingTransparencyMessageLabels,
      sendOnboardingTransparencyMessage,
    ],
  );

  const sendOnboardingEntryMethodMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext(nextContext);
      saveOnboardingConversationContext(nextContext);
    },
    [buildMessageOptions, sendMessage],
  );

  const onboardingEntryMethodMessageLabels = useMemo(
    () => ({
      openAccess: t('onboardingEntryMethodSetOpen'),
      inviteOnly: t('onboardingEntryMethodSetInvite'),
      tokenBased: t('onboardingEntryMethodSetToken'),
    }),
    [t],
  );

  const handleOnboardingEntryMethodConfirm = useCallback(
    async (method: OnboardingEntryMethod) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingEntryMethodSubmitMessage(
          method,
          onboardingEntryMethodMessageLabels,
        );
        const nextContext = applyOnboardingEntryMethodToContext(
          baseContext,
          method,
          message,
        );
        await sendOnboardingEntryMethodMessage(message, nextContext);
      } catch (err) {
        console.error(
          '[AiLeftPanel] entry method confirm sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingEntryMethodMessageLabels,
      sendOnboardingEntryMethodMessage,
    ],
  );

  useEffect(() => {
    const active = onboardingContext?.activeGovernanceProposal;
    if (active?.proposalType !== 'change_voting_method') return;

    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (!message || message.role !== 'assistant') continue;
      const parts = message.parts ?? [];
      for (let j = parts.length - 1; j >= 0; j -= 1) {
        const part = parts[j] as {
          type?: string;
          state?: string;
          output?: { ok?: boolean; partial?: boolean };
        };
        if (part.type !== 'tool-prepare_governance_proposal') continue;
        if (part.state !== 'output-available') continue;
        if (part.output?.ok !== true || part.output.partial !== false) continue;

        const method = active.collectedFields.voting_method;
        if (method !== '1m1v' && method !== '1v1v' && method !== '1t1v') return;

        const toolKey = `${message.id ?? 'm'}:${j}`;
        if (completedVotingMethodToolKeyRef.current === toolKey) return;
        if (onboardingContext?.votingMethod) {
          completedVotingMethodToolKeyRef.current = toolKey;
          return;
        }

        completedVotingMethodToolKeyRef.current = toolKey;
        setOnboardingContext((current) => {
          if (!current || current.votingMethod) return current;
          const currentActive = current.activeGovernanceProposal;
          if (currentActive?.proposalType !== 'change_voting_method') {
            return current;
          }
          const next = completeVotingMethodGovernanceWalkthrough(
            current,
            method,
          );
          saveOnboardingConversationContext(next);
          return next;
        });
        return;
      }
    }
  }, [messages, onboardingContext]);

  const sendOnboardingVotingMethodMessage = useCallback(
    async (text: string, nextContext: OnboardingConversationContext) => {
      const options = await buildMessageOptions(nextContext);
      await sendMessage(
        { role: 'user', parts: [{ type: 'text', text }] },
        options,
      );
      setOnboardingContext((current) => {
        if (current?.votingMethod) return current;
        saveOnboardingConversationContext(nextContext);
        return nextContext;
      });
    },
    [buildMessageOptions, sendMessage],
  );

  const onboardingVotingMethodMessageLabels = useMemo(
    () => ({
      oneMemberOneVote: t('onboardingVotingMethodSetOneMemberOneVote'),
      oneVoiceOneVote: t('onboardingVotingMethodSetOneVoiceOneVote'),
      oneTokenOneVote: t('onboardingVotingMethodSetOneTokenOneVote'),
    }),
    [t],
  );

  const handleOnboardingVotingMethodSelect = useCallback(
    async (method: OnboardingVotingMethod) => {
      if (isStreaming) return;
      try {
        clearError();
        const baseContext = ensureSpaceSetupContext(onboardingContext, lang);
        const message = formatOnboardingVotingMethodSubmitMessage(
          method,
          onboardingVotingMethodMessageLabels,
        );
        const nextContext = applyOnboardingVotingMethodToContext(
          baseContext,
          method,
          message,
        );
        await sendOnboardingVotingMethodMessage(message, nextContext);

        const targetSlug =
          nextContext.createdSpaceSlug?.trim() ||
          spaceSlug?.trim() ||
          onboardingContext?.createdSpaceSlug?.trim();
        if (targetSlug) {
          writeOnboardingVotingMethodResubmitData({ method });
          openAiPanel();
          const proposalPath = getChangeVotingMethodProposalPath(
            lang,
            targetSlug,
          );
          if (!isSameAppPath(proposalPath, pathname)) {
            router.push(proposalPath);
          }
        }
      } catch (err) {
        console.error(
          '[AiLeftPanel] voting method select sendMessage error:',
          err,
        );
      }
    },
    [
      clearError,
      isStreaming,
      lang,
      onboardingContext,
      onboardingVotingMethodMessageLabels,
      openAiPanel,
      pathname,
      router,
      sendOnboardingVotingMethodMessage,
      spaceSlug,
    ],
  );

  useEffect(() => {
    openVotingMethodFromChatRef.current = async (
      userText: string,
      assistantText: string,
    ) => {
      if (
        !isPostCreateOnboardingPhase(onboardingContext) ||
        hasActiveVotingMethodDraft(onboardingContext) ||
        onboardingContext?.votingMethod ||
        isStreaming
      ) {
        return false;
      }
      if (
        !shouldOpenOnboardingVotingMethodProposal({
          userText,
          assistantText,
          votingMethodAlreadySet: Boolean(onboardingContext?.votingMethod),
        })
      ) {
        return false;
      }
      const method = inferOnboardingVotingMethodFromConversation({
        userText,
        assistantText,
      });
      if (!method) return false;
      await handleOnboardingVotingMethodSelect(method);
      return true;
    };
  }, [handleOnboardingVotingMethodSelect, isStreaming, onboardingContext]);

  const lastAssistantMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i] as ChatUIMessage | undefined;
      const text = extractAssistantTextFromMessage(message);
      if (text && message) return message;
    }
    return null;
  }, [messages]);
  const lastAssistantText = lastAssistantMessage
    ? extractAssistantTextFromMessage(lastAssistantMessage)
    : '';
  const lastAssistantMessageId = lastAssistantMessage?.id ?? '';

  const handleVoiceTranscriptSend = useCallback(
    async (text: string) => {
      if (blockSpaceAiForInteraction) return 'blocked' as const;
      const normalized = text.trim();
      if (!normalized || isStreaming) return 'skipped' as const;
      setInput('');
      setDraftAttachments([]);
      try {
        clearError();
        if (
          await openVotingMethodFromChatRef.current(
            normalized,
            lastAssistantText,
          )
        ) {
          return 'sent' as const;
        }
        const nextContext = isOnboardingSetup
          ? resolveSetupContextForUserMessage(
              normalized,
              onboardingContext,
              lang,
            )
          : undefined;
        const options = await buildMessageOptions(nextContext);
        await sendMessage(
          { role: 'user', parts: [{ type: 'text', text: normalized }] },
          options,
        );
        if (
          nextContext &&
          isOnboardingSetup &&
          nextContext !== onboardingContext
        ) {
          setOnboardingContext(nextContext);
          saveOnboardingConversationContext(nextContext);
        }
        return 'sent' as const;
      } catch (err) {
        console.error('[AiLeftPanel] voice send failed:', err);
        return 'failed' as const;
      }
    },
    [
      blockSpaceAiForInteraction,
      buildMessageOptions,
      clearError,
      isOnboardingSetup,
      isStreaming,
      lang,
      lastAssistantText,
      onboardingContext,
      sendMessage,
    ],
  );

  const recentTranscriptSummary = useMemo(
    () => buildRecentTranscriptSummaryFromChatMessages(messages),
    [messages],
  );

  const handleVoiceTranscriptTurn = useCallback(
    (turn: { role: 'user' | 'assistant'; text: string }) => {
      if (isStreaming) return;
      setMessages((prev) => {
        const next = appendVoiceTranscriptTurn(prev, turn);
        if (isOnboardingSetup) {
          saveOnboardingChatMessages(toStoredOnboardingChatMessages(next));
        }
        return next;
      });
    },
    [isOnboardingSetup, isStreaming, setMessages],
  );

  const voiceSessionContext = useMemo((): VoiceSessionContext | undefined => {
    if (!isVoiceInterview) return undefined;
    if (spaceSlug?.trim()) {
      if (isOnboardingSetup && onboardingContext) {
        return { ...onboardingContext, discoveryMode: 'voice_interview' };
      }
      return buildSpaceAdvisorVoiceSessionContext({
        spaceSlug,
        locale: lang,
      });
    }
    if (isMemberAiSurface) {
      return buildMemberHomeVoiceSessionContext({ locale: lang });
    }
    return undefined;
  }, [
    isMemberAiSurface,
    isOnboardingSetup,
    isVoiceInterview,
    lang,
    onboardingContext,
    spaceSlug,
  ]);

  const voiceInterview = useOnboardingVoiceDiscovery({
    enabled: isVoiceInterview && !isLoading && isAuthenticated,
    isStreaming,
    lastAssistantText,
    lastAssistantMessageId,
    locale: lang,
    activeSpaceSlug: voicePrefSlug,
    conversationContext: voiceSessionContext,
    recentTranscriptSummary: isMemberAiSurface
      ? undefined
      : recentTranscriptSummary,
    getAccessToken,
    // An open mic must not cancel a member-panel reply that is still writing.
    onStopChat: isMemberAiSurface ? undefined : stop,
    onSendTranscript: handleVoiceTranscriptSend,
    onTranscriptTurn: handleVoiceTranscriptTurn,
    captureMicrophone: micOn,
    // On Home the center chat yields while this panel's sound is on, so the
    // two speakers do not play at once.
    speakReplies: soundOn,
    // Match LIVE: Realtime marin on every surface. Exact-speech TTS changed
    // the home speaker away from production rhythm and tone.
    speakEarlyLeadIn: !isMemberAiSurface,
    speakDisplayedText: false,
  });

  useLayoutEffect(() => {
    const speaking = isMemberHomePath(pathname) && conversationOpen && soundOn;
    setHomeLeftPanelVoiceActive(speaking);
    return () => {
      if (speaking) setHomeLeftPanelVoiceActive(false);
    };
  }, [conversationOpen, pathname, soundOn]);

  // Show dictation in the composer while they speak, so they can see it land.
  const lastDictationRef = useRef('');
  useEffect(() => {
    if (!conversationOpen || !micOn) {
      lastDictationRef.current = '';
      return;
    }
    const live = voiceInterview.liveTranscript.trim();
    if (live) {
      lastDictationRef.current = live;
      setInput(live);
      return;
    }
    if (!lastDictationRef.current) return;
    const previous = lastDictationRef.current;
    lastDictationRef.current = '';
    setInput((current) => (current.trim() === previous ? '' : current));
  }, [conversationOpen, micOn, voiceInterview.liveTranscript]);

  const toggleSound = useCallback(() => {
    setSoundOn((current) => {
      const next = !current;
      if (next) void voiceInterview.startListening();
      else voiceInterview.stopSpeaking();
      writeSpaceVoiceOn(voicePrefSlug, 'sound', next);
      return next;
    });
  }, [
    voiceInterview.startListening,
    voiceInterview.stopSpeaking,
    voicePrefSlug,
  ]);

  const toggleMic = useCallback(() => {
    const micNeedsGrant =
      voiceInterview.voiceError === 'not-allowed' ||
      voiceInterview.voiceError === 'audio-capture';
    if (micOn && micNeedsGrant) {
      void voiceInterview.startListening();
      return;
    }
    setMicOn((current) => {
      const next = !current;
      if (next) void voiceInterview.startListening();
      writeSpaceVoiceOn(voicePrefSlug, 'mic', next);
      return next;
    });
  }, [
    micOn,
    voiceInterview.startListening,
    voiceInterview.voiceError,
    voicePrefSlug,
  ]);

  const handleTriggerClick = useCallback(() => {
    if (isAiOpen || overlayVisible) {
      handleOverlayClose();
      return;
    }
    if (mutuallyExclusivePanels && rightOpen) {
      closeHumanChatPanel();
    }
    showAiOverlay();
  }, [
    handleOverlayClose,
    isAiOpen,
    overlayVisible,
    mutuallyExclusivePanels,
    rightOpen,
    closeHumanChatPanel,
    showAiOverlay,
  ]);
  const shouldCloseFromTrigger = isAiOpen || overlayVisible;
  // Collapsed rail / overlay open: keep the space mark (overlay header has no
  // leftSlot, so this never doubles). Only the docked AI conversation rail
  // swaps to a menu icon — swapping on overlayVisible flashed a hamburger
  // for a frame during the expand width animation.
  const showSpaceMarkOnTrigger = Boolean(spaceSlug?.trim()) && !isAiOpen;

  // Match `DESKTOP_CHROME_BREAKPOINT_PX` in panel-wrap-layout: below xl the
  // open AI conversation presents from the right (phone sheet / iPad rail).
  // That right surface should use the messages close pattern — not the
  // hamburger. Desktop left AI keeps the rail + trailing close.
  const [isDesktopChrome, setIsDesktopChrome] = useState(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(min-width: 1280px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const sync = () => setIsDesktopChrome(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const aiPresentedFromRight =
    embed !== 'page' &&
    !isOnboardingPath &&
    !isDesktopChrome &&
    isAiOpen &&
    !overlayVisible;

  const triggerButton = (
    <button
      type="button"
      onClick={handleTriggerClick}
      className={
        showSpaceMarkOnTrigger
          ? 'box-border flex h-[36px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-full border-0 bg-transparent p-0 shadow-none outline-none ring-0'
          : MENU_TRIGGER_CANVAS_CLASS
      }
      aria-label={shouldCloseFromTrigger ? t('closePanel') : t('openPanel')}
    >
      {showSpaceMarkOnTrigger ? (
        assistantAvatarUrl ? (
          <OptimizedAvatarImage
            src={assistantAvatarUrl}
            alt=""
            pixelSize={72}
            className="pointer-events-none h-full w-full object-cover"
          />
        ) : (
          <span
            className="block h-full w-full rounded-full bg-muted"
            aria-hidden
          />
        )
      ) : (
        <Menu className="craft-icon pointer-events-none" />
      )}
    </button>
  );
  const closeButton = shouldCloseFromTrigger ? (
    <button
      type="button"
      onClick={handleOverlayClose}
      className={MENU_CLOSE_BUTTON_CLASS}
      title={t('hidePanel')}
      aria-label={t('closePanel')}
    >
      <PanelLeftClose className="craft-icon" />
    </button>
  ) : undefined;
  // Right-docked AI (mobile/tablet): leading PanelRightClose like messages.
  const rightDockCloseButton = (
    <button
      type="button"
      onClick={handleOverlayClose}
      className={MENU_CLOSE_BUTTON_CLASS}
      title={t('hidePanel')}
      aria-label={t('closePanel')}
    >
      <PanelRightClose className="craft-icon" />
    </button>
  );
  const conversationHeaderProps = aiPresentedFromRight
    ? {
        showCloseButton: false as const,
        leftSlot: rightDockCloseButton,
      }
    : {
        showCloseButton: false as const,
        collapseLeftSlotAtXl: !isOnboardingPath,
        leftSlot: triggerButton,
        rightSlot: closeButton,
      };

  const collapsedRailHeaderClass = `flex h-[var(--menu-top-height,70px)] min-w-0 flex-shrink-0 items-center justify-center border-b border-border px-4 py-2 ${NAV_CHROME_SURFACE_CLASS}`;
  // Outer clips; the screen list inside scrolls so Settings + recent spaces stay put.
  const collapsedRailContentClass = `relative flex min-h-0 flex-1 flex-col overflow-hidden ${NAV_CHROME_SURFACE_CLASS}`;
  const leftMenuFooter = (
    mode: 'collapsed' | 'expanded',
    keyPrefix: string,
  ) => (
    <>
      {spaceSettingsItem ? (
        <SidebarGroup className="p-2 pb-0">
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {renderSectionNavItem(
                spaceSettingsItem,
                mode,
                `settings-${keyPrefix}`,
              )}
            </SidebarMenu>
            <div className="mt-2 h-px bg-border/60" aria-hidden />
          </SidebarGroupContent>
        </SidebarGroup>
      ) : null}
      {recentSpaces.length > 0 ? (
        mode === 'collapsed' ? (
          <div className="max-xl:hidden">
            {renderRecentSpacesSection('collapsed', `recent-${keyPrefix}`)}
          </div>
        ) : (
          renderRecentSpacesSection('expanded', `recent-${keyPrefix}`)
        )
      ) : null}
    </>
  );
  const collapsedMenu = (
    <LeftMenuScrollSection
      key={`collapsed-nav-${menuNavItems.length}`}
      moreLabel={tCommon('moreNav')}
      nav={
        <SidebarGroup className="p-0">
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {menuNavItems.map((item) =>
                renderSectionNavItem(item, 'collapsed', 'collapsed'),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      }
      footer={leftMenuFooter('collapsed', 'collapsed')}
    />
  );
  // Below xl the bottom menu is the chrome, so the open conversation can
  // show spaces in this column. On the wide layout the icon menu stays.
  const collapsedRailBody = (
    <>
      {isAiOpen ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden xl:hidden">
          <MobileSpacesSubnav lang={lang} activeSlug={spaceSlug} embedded />
        </div>
      ) : null}
      <div
        className={
          isAiOpen
            ? 'hidden min-h-0 flex-1 flex-col xl:flex'
            : 'flex min-h-0 flex-1 flex-col'
        }
      >
        {collapsedMenu}
      </div>
    </>
  );
  const renderCollapsedRail = (landmarks: boolean) => {
    const trigger = (
      <div className="flex h-[36px] w-[36px] shrink-0 items-center justify-center">
        {triggerButton}
      </div>
    );
    if (landmarks) {
      return (
        <>
          <SidebarHeader className={collapsedRailHeaderClass}>
            {trigger}
          </SidebarHeader>
          <SidebarContent className={collapsedRailContentClass}>
            {collapsedRailBody}
          </SidebarContent>
        </>
      );
    }
    // Docked beside the conversation: plain divs so the AI panel keeps the
    // only `data-sidebar="header"` landmark.
    return (
      <>
        <div
          className={`${collapsedRailHeaderClass} flex shrink-0 flex-col gap-2`}
        >
          {trigger}
        </div>
        <div className={collapsedRailContentClass}>{collapsedRailBody}</div>
      </>
    );
  };
  const withDesktopIconRail = (conversation: ReactNode) => {
    if (isOnboardingPath) return conversation;
    if (embed === 'page') {
      return (
        <div className="flex min-h-[24rem] w-full min-w-0 flex-col overflow-x-clip bg-transparent [&_[data-sidebar=header]]:hidden [&_[data-sidebar=content]]:overflow-x-hidden [&_[data-collapsible=icon]]:hidden">
          {conversation}
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-0 w-full flex-1">
        <div
          className={`group hidden h-full w-(--sidebar-width-icon) shrink-0 flex-col overflow-hidden border-r border-border xl:flex ${NAV_CHROME_SURFACE_CLASS}`}
          data-collapsible="icon"
          data-state="collapsed"
        >
          {renderCollapsedRail(false)}
        </div>
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-page-background dark:bg-background-2">
          {conversation}
        </div>
      </div>
    );
  };

  if (!isAiOpen && embed !== 'page') {
    if (overlayVisible) {
      return (
        <>
          <SidebarHeader className={`p-0 ${NAV_CHROME_SURFACE_CLASS}`}>
            <AiPanelHeader
              className={NAV_CHROME_SURFACE_CLASS}
              showCloseButton={false}
              rightSlot={closeButton}
            />
          </SidebarHeader>
          <SidebarContent
            className={`${NAV_CHROME_SURFACE_CLASS} gap-0 overflow-hidden`}
          >
            <LeftMenuScrollSection
              key={`overlay-nav-${menuNavItems.length}`}
              moreLabel={tCommon('moreNav')}
              nav={
                <SidebarGroup className="p-0">
                  <SidebarGroupContent>
                    <SidebarMenu className="gap-2">
                      {menuNavItems.map((item) =>
                        renderSectionNavItem(item, 'expanded', 'overlay'),
                      )}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              }
              footer={leftMenuFooter('expanded', 'overlay')}
            />
          </SidebarContent>
        </>
      );
    }

    return renderCollapsedRail(true);
  }

  const conversationSurface =
    embed === 'page'
      ? 'bg-transparent'
      : 'bg-page-background dark:bg-background-2';

  if (isLoading) {
    return withDesktopIconRail(
      <>
        <SidebarHeader className={cn(conversationSurface, 'p-0')}>
          <AiPanelHeader {...conversationHeaderProps} />
        </SidebarHeader>
        <SidebarContent
          className={cn(
            'flex flex-1 items-center justify-center',
            conversationSurface,
          )}
        >
          <div className="text-sm text-muted-foreground">{t('loading')}</div>
        </SidebarContent>
      </>,
    );
  }

  if (blockSpaceAiForActivityAccess) {
    return withDesktopIconRail(
      <>
        <SidebarHeader className={cn(conversationSurface, 'p-0')}>
          <AiPanelHeader {...conversationHeaderProps} />
        </SidebarHeader>
        <SidebarContent
          className={cn(
            'flex flex-1 items-center justify-center px-6',
            conversationSurface,
          )}
        >
          <SpaceAccessDenied
            userState={userSpaceState}
            spaceId={effectiveSpaceWeb3Id}
            spaceSlug={spaceSlug ?? undefined}
          />
        </SidebarContent>
      </>,
    );
  }

  if (!isAuthenticated) {
    return withDesktopIconRail(
      <>
        <SidebarHeader className={cn(conversationSurface, 'p-0')}>
          <AiPanelHeader {...conversationHeaderProps} />
        </SidebarHeader>
        <SidebarContent
          className={cn(
            'flex flex-1 items-center justify-center px-6',
            conversationSurface,
          )}
        >
          <SpaceAccessDenied
            userState={userSpaceState}
            spaceId={effectiveSpaceWeb3Id}
            spaceSlug={spaceSlug ?? undefined}
          />
        </SidebarContent>
      </>,
    );
  }

  return withDesktopIconRail(
    <>
      <SidebarHeader className={cn(conversationSurface, 'p-0')}>
        <AiPanelHeader {...conversationHeaderProps} />
      </SidebarHeader>
      <SidebarContent className={cn(conversationSurface, 'min-h-0')}>
        {spaceSlug && blockSpaceAiForSubscription ? (
          <div className="mx-3 mt-3 shrink-0">
            <AiPanelSubscriptionBanner spaceSlug={spaceSlug} />
          </div>
        ) : null}
        {spaceSlug &&
        blockSpaceAiForMembership &&
        hasSpaceActivityAccess &&
        isAuthenticated &&
        !isUserSpaceStateLoading ? (
          <div className="mx-3 mt-3 shrink-0">
            <SpaceAccessDenied
              userState={userSpaceState}
              spaceId={effectiveSpaceWeb3Id}
              spaceSlug={spaceSlug}
              className="py-4"
            />
          </div>
        ) : null}
        {error && !blockSpaceAiForInteraction ? (
          <div
            role="alert"
            className="mx-3 mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <div>{t('streamError')}</div>
            {error instanceof Error && error.message ? (
              <div className="mt-1 whitespace-pre-wrap break-words font-mono text-xs opacity-90">
                {formatChatStreamErrorMessage(error)}
              </div>
            ) : null}
          </div>
        ) : null}
        {showCreateSpaceWithWalletFlowError ? (
          <div
            role="alert"
            className="mx-3 mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <div>{t('streamError')}</div>
            {showNestedWalletCreateError ? (
              <div className="mt-1 text-xs opacity-90">
                {t('nestedSpaceWalletError')}
              </div>
            ) : createSpaceWithWalletFlowErrors.length > 0 ? (
              <div className="mt-1 whitespace-pre-wrap break-words font-mono text-xs opacity-90">
                {createSpaceWithWalletFlowErrors
                  .map((item) =>
                    item instanceof Error ? item.message : String(item),
                  )
                  .join('\n')}
              </div>
            ) : null}
          </div>
        ) : null}
        {isCreateAgreementWithWalletFlowError ? (
          <div
            role="alert"
            className="mx-3 mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <div>{t('streamError')}</div>
            {createAgreementWithWalletFlowErrors.length > 0 ? (
              <div className="mt-1 text-xs opacity-90">
                {t('walletAgreementError')}
              </div>
            ) : null}
          </div>
        ) : null}
        <AiPanelMessages
          messages={messages as ChatUIMessage[]}
          suggestionItems={suggestionItems}
          welcomeText={welcomeText}
          showInlineSuggestions={
            embed !== 'page' && !hasUserMessage && !blockSpaceAiForInteraction
          }
          onSuggestionSelect={
            blockSpaceAiForInteraction ? undefined : handleSuggestionSelect
          }
          onActionReplySelect={
            blockSpaceAiForInteraction ? undefined : handleActionReplySelect
          }
          activeSpaceName={activeSpaceName}
          userAvatarUrl={userAvatarUrl}
          userDisplayName={userDisplayName}
          userPersonId={me?.id}
          assistantAvatarUrl={assistantAvatarUrl}
          isStreaming={isStreaming}
          onboardingContext={onboardingContext}
          onOnboardingLocationConfirm={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingLocationConfirm
          }
          onOnboardingLocationSkip={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingLocationSkip
          }
          onOnboardingSetupJourneySelect={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingSetupJourneySelect
          }
          onOnboardingActivationSelect={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingActivationSelect
          }
          onOnboardingTransparencyConfirm={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingTransparencyConfirm
          }
          onOnboardingDiscoverabilityConfirm={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingDiscoverabilityConfirm
          }
          onOnboardingEntryMethodConfirm={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingEntryMethodConfirm
          }
          onOnboardingVotingMethodSelect={
            blockSpaceAiForSubscription
              ? undefined
              : handleOnboardingVotingMethodSelect
          }
        />
      </SidebarContent>
      <SidebarFooter
        className={cn(
          // Drop the default footer gap-2 / p-2 so chips sit on the composer
          // the same way as overview (`pb-2` only, no extra stack spacing).
          'relative z-20 gap-0 overflow-visible p-0',
          conversationSurface,
        )}
      >
        {(embed === 'page' || hasUserMessage) && !blockSpaceAiForInteraction ? (
          <AiPanelSuggestions
            items={suggestionItems}
            onSelect={handleSuggestionSelect}
            variant="tags"
            wrap={embed === 'page'}
          />
        ) : null}
        {dialogue && voiceInterview.voiceError ? (
          <p className="px-4 pb-1 text-1 text-neutral-11">
            {voiceInterview.voiceError === 'unsupported'
              ? t('onboardingVoiceUnsupported')
              : voiceInterview.voiceError === 'not-allowed'
              ? t('onboardingVoicePermissionDenied')
              : voiceInterview.voiceError === 'audio-capture'
              ? t('onboardingVoiceMicUnavailable')
              : voiceInterview.voiceError === 'network'
              ? t('onboardingVoiceNetworkError')
              : t('onboardingVoiceSessionError')}
          </p>
        ) : null}
        <AiPanelChatBar
          value={input}
          onChange={setInput}
          onSend={handleSend}
          draftAttachments={draftAttachments}
          onDraftAttachmentsChange={setDraftAttachments}
          onStop={handleStop}
          isStreaming={isStreaming}
          composerDisabled={blockSpaceAiForInteraction}
          framed={embed === 'page'}
          // Chips always sit above on the page embed; drop framed pt-3 so
          // the gap is only the chip row’s pb-2 (same as overview).
          flushTop={embed === 'page' && !blockSpaceAiForInteraction}
          topRule={embed !== 'page'}
          conversationMicrophone={
            conversationOpen
              ? {
                  active: micOn,
                  hearing: micOn && voiceInterview.userSpeaking,
                  onToggle: toggleMic,
                  muteLabel: t('conversationMicMute'),
                  unmuteLabel: t('conversationMicUnmute'),
                }
              : undefined
          }
          accessory={
            conversationOpen ? (
              <button
                type="button"
                aria-pressed={soundOn}
                aria-label={
                  soundOn
                    ? t('conversationSoundMute')
                    : t('conversationSoundUnmute')
                }
                title={
                  soundOn
                    ? t('conversationSoundMute')
                    : t('conversationSoundUnmute')
                }
                onClick={toggleSound}
                className={cn(
                  'box-border inline-grid h-[36px] w-[36px] min-h-[36px] min-w-[36px] place-items-center bg-transparent p-0 text-muted-foreground hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                  soundOn && 'text-foreground',
                )}
              >
                {soundOn ? (
                  <Volume2 className="h-4 w-4" strokeWidth={2} aria-hidden />
                ) : (
                  <VolumeX className="h-4 w-4" strokeWidth={2} aria-hidden />
                )}
              </button>
            ) : null
          }
        />
      </SidebarFooter>
    </>,
  );
}
