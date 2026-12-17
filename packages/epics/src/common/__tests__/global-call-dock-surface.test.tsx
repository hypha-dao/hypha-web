// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { Room } from 'livekit-client';
import { Track } from 'livekit-client';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalCallDockOverlay } from '../global-call-dock-overlay';
import {
  FakeRoom,
  installFakeMediaEnvironment,
  type SrcObjectLog,
} from '../human-chat-panel/__tests__/fake-livekit-room';

/**
 * #2597 Step C: the dock overlay renders the call surface in every window. Replaces the
 * source-text checks of `call-regression-manual-gates.test.ts` that read the overlay's toolbar
 * wiring (`dockControlsVariant`, `showScaleWarning={…}`, `'screenshare_essential'`).
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const viewport = { mobile: false, coarse: false };
vi.mock('@hypha-platform/ui', () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  const Dialog = ({
    open,
    children,
  }: {
    open?: boolean;
    children?: ReactNode;
  }) => (open ? <div role="alertdialog">{children}</div> : null);
  return {
    useIsMobile: () => viewport.mobile,
    usePrefersCoarsePointer: () => viewport.coarse,
    MOBILE_BREAKPOINT_PX: 768,
    Skeleton: () => null,
    Button: (props: ComponentProps<'button'>) => <button {...props} />,
    AlertDialog: Dialog,
    AlertDialogAction: (props: ComponentProps<'button'>) => (
      <button {...props} />
    ),
    AlertDialogCancel: (props: ComponentProps<'button'>) => (
      <button {...props} />
    ),
    AlertDialogContent: Pass,
    AlertDialogDescription: Pass,
    AlertDialogFooter: Pass,
    AlertDialogHeader: Pass,
    AlertDialogTitle: Pass,
    DropdownMenu: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuContent: () => null,
    DropdownMenuRadioGroup: Pass,
    DropdownMenuRadioItem: Pass,
  };
});

/** Only the locale list is read here; the package index also loads the Next middleware. */
vi.mock('@hypha-platform/i18n', () => ({
  routing: { locales: ['en', 'de', 'es', 'fr', 'pt', 'nl', 'no', 'mk'] },
}));

/** On, but offered only where the browser has it: a test that needs it stubs it. */
vi.mock('@hypha-platform/feature-flags/client', () => ({
  getEnableCallDocumentPip: () => true,
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    useMatrix: () => ({
      client: null,
      refreshSession: vi.fn(),
      sessionRefreshFailedDuringCall: false,
    }),
    useMe: () => ({ person: null }),
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({ privyUserId: undefined }),
  };
});

const nav = vi.hoisted(() => ({
  pathname: '/en/dho/example-space/coherence',
  push: (() => undefined) as (href: string) => void,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: (href: string) => nav.push(href) }),
}));

const signalThread = vi.hoisted(() => ({
  value: null as null | {
    roomId: string;
    signalTitle: string;
    signalSlug: string;
    spaceSlug: string;
  },
}));
vi.mock('../human-chat-panel/resolve-signal-thread-by-matrix-room', () => ({
  resolveSignalThreadByMatrixRoom: async () => signalThread.value,
}));

vi.mock('../human-chat-panel-context', () => ({
  useHumanChatPanel: () => ({
    openHumanChatPanel: vi.fn(),
    openCoherenceChat: vi.fn(),
  }),
}));

/** By slug, so a test can tell the call's space from the browsed one. */
vi.mock('../human-chat-panel/use-call-space-accent', () => ({
  useCallSpaceAccent: (slug: string | null) =>
    slug ? { '--space-accent': `accent-of-${slug}` } : {},
}));

vi.mock('../human-chat-panel/use-call-member-label-resolver', () => ({
  useCallMemberLabelResolver: () => (id: string | undefined) => id ?? '',
}));

vi.mock('../use-call-auto-pip', () => ({
  useCallAutoPip: () => undefined,
  useCallAutoPipSupported: () => false,
}));

vi.mock('../use-call-browser-fullscreen', () => ({
  useCallBrowserFullscreen: () => ({
    isSupported: true,
    isActive: false,
    enter: vi.fn(async () => true),
    exit: vi.fn(),
  }),
}));

vi.mock('../use-call-document-keepalive', () => ({
  useCallDocumentKeepalive: () => undefined,
}));

vi.mock('../human-chat-panel/use-screenshare-tab-audio-prompt', () => ({
  useScreenshareTabAudioPrompt: () => ({
    onStartScreenshare: vi.fn(),
    onStopScreenshare: vi.fn(),
    screenshareTabAudioPromptDialog: null,
  }),
}));

const ME = '@me:hypha.test';
let dock: Record<string, unknown>;
vi.mock('../global-call-dock-api', () => ({
  useGlobalCallDock: () => dock,
}));

let media: SrcObjectLog;

function makeDock(patch: Record<string, unknown> = {}) {
  const room = new FakeRoom(`${ME}:tab-me`);
  const ana = room.addRemote('@ana:hypha.test:tab-a', 'PA_ana');
  ana.publish(Track.Source.Camera, 'ana-cam');
  ana.publish(Track.Source.Microphone, 'ana-mic');
  room.localParticipant.publish(Track.Source.Camera, 'me-cam');
  room.localParticipant.publish(Track.Source.Microphone, 'me-mic');
  const noop = () => undefined;
  dock = {
    activeRoomId: '!room:hypha.test',
    activeSpaceSlug: 'example-space',
    pinnedCallSpaceSlug: null,
    showFloatingDock: true,
    dockMode: 'thumbnail',
    setDockMode: vi.fn(),
    pendingRoomSwitchConfirm: null,
    confirmRoomSwitch: vi.fn(),
    cancelRoomSwitch: noop,
    isRoomSwitchPending: false,
    pendingRefreshDeviceConfirm: null,
    confirmRefreshDevice: noop,
    cancelRefreshDevice: noop,
    callState: 'connected',
    callKind: 'video',
    errorCode: null,
    screenshareErrorCode: null,
    dismissScreenshareError: noop,
    screenshareTabAudioMissing: false,
    dismissScreenshareTabAudioHint: noop,
    retryScreenshareWithTabAudio: vi.fn(),
    cameraAccessBlocked: false,
    dismissCameraAccessBlocked: noop,
    cameraDevices: [],
    selectedCameraDeviceId: null,
    cameraSwitching: false,
    setCameraDevice: noop,
    refreshCameraDevices: noop,
    cameraDeviceNotice: null,
    dismissCameraDeviceNotice: noop,
    microphoneDevices: [],
    selectedMicrophoneDeviceId: null,
    microphoneSwitching: false,
    setMicrophoneDevice: noop,
    refreshMicrophoneDevices: noop,
    microphoneDeviceNotice: null,
    dismissMicrophoneDeviceNotice: noop,
    speakerSelectionSupported: false,
    speakerDevices: [],
    selectedSpeakerDeviceId: null,
    setSpeakerDevice: noop,
    refreshSpeakerDevices: noop,
    dismissCallError: noop,
    retryFromError: noop,
    isLocalVideoMuted: false,
    isScreensharing: false,
    remoteScreenshareActive: false,
    othersInRoomCallCount: 1,
    remoteMediaStall: false,
    remoteMediaWarming: false,
    turnServerUnavailable: false,
    dismissTurnServerUnavailableBanner: noop,
    dismissRemoteMediaStallBanner: noop,
    retryRemoteMediaConnection: noop,
    feedVersion: 0,
    activeSpeakerKey: null,
    inCallUserIdsForRoster: [],
    room: room as unknown as Room,
    roomGroupCallDeviceCount: 2,
    isMicrophoneMuted: false,
    setMicrophoneMuted: vi.fn(),
    setCameraMuted: vi.fn(),
    toggleScreensharing: vi.fn(),
    setScreensharingEnabled: vi.fn(),
    screenshareTakeoverIncoming: null,
    screenshareTakeoverPendingId: null,
    screenshareTakeoverDenied: false,
    approveScreenshareTakeover: vi.fn(),
    denyScreenshareTakeover: vi.fn(),
    cancelScreenshareTakeoverRequest: vi.fn(),
    dismissScreenshareTakeoverPrompt: noop,
    voiceProcessingPreset: 'standard',
    setVoiceProcessingPreset: vi.fn(),
    unsupportedVoiceProcessingConstraints: null,
    backgroundEffect: { kind: 'none' },
    setBackgroundEffect: noop,
    backgroundEffectStatus: 'idle',
    backgroundEffectSlow: false,
    backgroundEffectSupported: false,
    spaceBackgroundImage: null,
    callSpaceLogoUrl: null,
    backgroundUploads: null,
    onBackgroundMenuOpen: noop,
    captureMode: 'none',
    capturePreference: 'transcript_only',
    capturePreferenceSelected: false,
    setCapturePreference: noop,
    startCapture: noop,
    pauseCapture: noop,
    resumeCapture: noop,
    stopCapture: noop,
    recordingStatus: 'idle',
    recordingError: null,
    recordingWarning: null,
    canRetryRecordingUpload: false,
    retryRecordingUpload: vi.fn(),
    captureConsent: null,
    leave: vi.fn(),
    canSendCallReactions: true,
    localHandRaised: false,
    sendReaction: vi.fn(),
    toggleRaiseHand: vi.fn(),
    raisedHands: [],
    localMood: null,
    localEmojiCapped: false,
    sendMood: vi.fn(),
    getTileReactions: () => ({ mood: null, emoji: [], flashId: null }),
    isHandRaised: () => false,
    getRaiseHandOrder: () => null,
    reactionsVersion: 0,
    ...patch,
  };
}

beforeEach(() => {
  // The notice queue reads Date.now(); timers stay real for `waitFor`.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  nav.pathname = '/en/dho/example-space/coherence';
  nav.push = () => undefined;
  signalThread.value = null;
  media = installFakeMediaEnvironment();
  viewport.mobile = false;
  viewport.coarse = false;
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  media.restore();
  vi.useRealTimers();
});

const surfaceMode = () =>
  document
    .querySelector('[data-call-surface]')
    ?.getAttribute('data-call-surface');
const barLabels = () =>
  Array.from(document.querySelectorAll('[data-call-controls-bar] button')).map(
    (b) => b.getAttribute('aria-label') ?? '',
  );

/** The layout picker lives in the settings drawer, which starts closed in a dock. */
function layoutPicker() {
  const toggle = document.querySelector<HTMLButtonElement>(
    '[data-call-settings-drawer-toggle]',
  );
  if (!document.querySelector('[data-call-layout-picker]') && toggle) {
    fireEvent.click(toggle);
  }
  return document.querySelector<HTMLButtonElement>('[data-call-layout-picker]');
}

function renderDock() {
  return render(<GlobalCallDockOverlay useMembers={vi.fn() as never} />);
}

describe('dock overlay renders the call surface', () => {
  it('docked: the floating bar with Leave, the window actions in the header, the short layout list', () => {
    makeDock();
    renderDock();
    expect(surfaceMode()).toBe('dock');
    expect(barLabels()).toContain('callLeave');
    expect(screen.getByRole('button', { name: 'expandLabel' })).toBeTruthy();
    const picker = layoutPicker();
    expect(picker).not.toBeNull();
    fireEvent.click(picker!);
    expect(
      Array.from(document.querySelectorAll('[data-call-layout-option]')).map(
        (el) => el.getAttribute('data-call-layout-option'),
      ),
    ).toEqual(['auto', 'grid', 'speaker', 'focus']);
  });

  it('a dock layout choice is stored apart from the maximized one', () => {
    makeDock();
    renderDock();
    fireEvent.click(layoutPicker()!);
    fireEvent.click(
      document.querySelector('[data-call-layout-option="speaker"]')!,
    );
    expect(
      window.localStorage.getItem('hypha.call.layout.compact.camera'),
    ).toBe('speaker');
    expect(window.localStorage.getItem('hypha.call.layout.camera')).toBeNull();
  });

  it('maximized: the same floating bar (one toolbar chrome in every window), with the layout picker', () => {
    makeDock({ dockMode: 'fullscreen' });
    renderDock();
    expect(surfaceMode()).toBe('max');
    expect(barLabels()).toContain('callLeave');
    expect(layoutPicker()).not.toBeNull();
  });

  it('phone: the surface goes edge to edge with the touch bar', () => {
    viewport.mobile = true;
    makeDock({ dockMode: 'fullscreen' });
    renderDock();
    expect(surfaceMode()).toBe('phone');
    const leave = screen.getByRole('button', { name: 'callLeave' });
    expect(leave.className).toContain('h-[44px]');
    // #2862 D15: the header carries the member count once; no extra status row repeats it.
    expect(screen.getAllByText('callTitle')).toHaveLength(1);
    expect(document.querySelector('[data-call-status-glass]')).toBeNull();
    expect(screen.queryByText('callBannerInCallWithOthers')).toBeNull();
    expect(screen.queryByText('callBannerInCallSoloLine1')).toBeNull();
  });

  it('own share: the narrow panel keeps mic, camera, share, More and Leave', () => {
    makeDock({ isScreensharing: true });
    renderDock();
    expect(surfaceMode()).toBe('sharePanel');
    const labels = barLabels();
    expect(labels).toEqual(
      expect.arrayContaining([
        'callControlsMicrophoneUnmutedAria',
        'callControlsCameraOnAria',
        'callControlsScreenshareActiveAria',
        'callControlsMore',
        'callLeave',
      ]),
    );
    expect(labels.some((l) => l.startsWith('callCaptureLabel'))).toBe(false);
  });

  it('no longer shows a scale warning in a big call (#2862 D15)', () => {
    makeDock({ roomGroupCallDeviceCount: 40 });
    renderDock();
    expect(screen.queryByText('callScaleWarningMessage')).toBeNull();
  });

  it('the bar drives the call: mic and Leave', () => {
    makeDock();
    renderDock();
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMicrophoneUnmutedAria' }),
    );
    expect(dock.setMicrophoneMuted).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'callLeave' }));
    expect(dock.leave).toHaveBeenCalledTimes(1);
  });

  it('a raised hand shows the chip, and the chip opens the list again (#2857)', async () => {
    makeDock({
      raisedHands: [{ userId: '@ana:hypha.test', raisedAt: 1 }],
    });
    renderDock();
    const card = () => document.querySelector('[data-call-notice]');
    await waitFor(() => expect(card()?.textContent).toContain('1. '));
    expect(card()?.textContent).toContain('callRaisedHandsTitle');
    fireEvent.click(document.querySelector('[data-call-notice-dismiss]')!);
    await waitFor(() => expect(card()).toBeNull());
    const chip = document
      .querySelector('[data-call-attention-chip]')
      ?.closest('button');
    expect(chip).toBeTruthy();
    fireEvent.click(chip!);
    await waitFor(() => expect(card()?.textContent).toContain('1. '));
  });

  it('the reactions menu sends a mood through the dock (#2857)', () => {
    const sendMood = vi.fn();
    makeDock({ dockMode: 'fullscreen', sendMood });
    renderDock();
    fireEvent.click(
      document.querySelector('[data-testid="call-react-trigger"]')!,
    );
    fireEvent.click(
      document.querySelector('[data-testid="call-mood-button-tension"]')!,
    );
    expect(sendMood).toHaveBeenCalledWith('tension');
  });

  it('remembers the bar edge in hypha.call.controlsPlacement', () => {
    makeDock({ dockMode: 'fullscreen' });
    renderDock();
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMoveLabel' }),
    );
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: 'callControlsPlacementLeft' }),
    );
    expect(window.localStorage.getItem('hypha.call.controlsPlacement')).toBe(
      'left',
    );
    expect(
      document
        .querySelector('[data-call-controls-placement]')
        ?.getAttribute('data-call-controls-placement'),
    ).toBe('left');
  });
});

describe("dock: go to the call's Space", () => {
  beforeEach(() => {
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const openSpace = () =>
    fireEvent.click(screen.getByRole('button', { name: 'openSpaceLabel' }));

  it("pushes the Space's Signals tab with the router by default", async () => {
    const push = vi.fn();
    nav.push = push;
    nav.pathname = '/en/dho/other-space/members';
    makeDock();
    renderDock();
    openSpace();
    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith('/en/dho/example-space/coherence'),
    );
  });

  it("pushes a signal call's own page", async () => {
    const push = vi.fn();
    nav.push = push;
    signalThread.value = {
      roomId: '!room:hypha.test',
      signalTitle: 'A signal',
      signalSlug: 'sig-1',
      spaceSlug: 'example-space',
    };
    makeDock();
    renderDock();
    openSpace();
    await vi.waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        '/en/dho/example-space/coherence/signal/sig-1',
      ),
    );
  });

  it('follows the given navigate instead of the router', async () => {
    const push = vi.fn();
    const navigate = vi.fn();
    nav.push = push;
    nav.pathname = '/en/dho/other-space/members';
    makeDock();
    render(
      <GlobalCallDockOverlay
        useMembers={vi.fn() as never}
        navigate={navigate}
      />,
    );
    openSpace();
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/en/dho/example-space/coherence'),
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('links in the given language when the path names none', async () => {
    const navigate = vi.fn();
    nav.pathname = '/overview';
    makeDock();
    render(
      <GlobalCallDockOverlay
        useMembers={vi.fn() as never}
        navigate={navigate}
        locale="pt"
      />,
    );
    openSpace();
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/pt/dho/example-space/coherence'),
    );
  });

  it('stays put on the Signals tab itself', async () => {
    const push = vi.fn();
    nav.push = push;
    makeDock();
    renderDock();
    openSpace();
    await new Promise((r) => setTimeout(r, 0));
    expect(push).not.toHaveBeenCalled();
  });
});

describe('dock: the Space button', () => {
  const spaceButton = () =>
    screen.queryByRole('button', { name: 'openSpaceLabel' });
  const renderWithout = () =>
    render(
      <GlobalCallDockOverlay
        useMembers={vi.fn() as never}
        showSpaceButton={false}
      />,
    );

  it('is in the docked window by default, and only there', () => {
    makeDock();
    renderDock();
    expect(surfaceMode()).toBe('dock');
    expect(spaceButton()).not.toBeNull();
    cleanup();

    makeDock({ dockMode: 'fullscreen' });
    renderDock();
    expect(surfaceMode()).toBe('max');
    expect(spaceButton()).toBeNull();
  });

  it('left out in every window; the other window buttons stay', () => {
    makeDock();
    renderWithout();
    expect(surfaceMode()).toBe('dock');
    expect(spaceButton()).toBeNull();
    expect(screen.getByRole('button', { name: 'expandLabel' })).toBeTruthy();
    cleanup();

    makeDock({ dockMode: 'fullscreen' });
    renderWithout();
    expect(surfaceMode()).toBe('max');
    expect(spaceButton()).toBeNull();
    expect(screen.getByRole('button', { name: 'minimizeLabel' })).toBeTruthy();
    cleanup();

    viewport.mobile = true;
    makeDock({ dockMode: 'fullscreen' });
    renderWithout();
    expect(surfaceMode()).toBe('phone');
    expect(spaceButton()).toBeNull();
    expect(barLabels()).toContain('callLeave');
  });

  it('in the picture-in-picture window: there by default, left out when off', async () => {
    // A frame's document has a window, which the role queries need.
    const frame = document.body.appendChild(document.createElement('iframe'));
    const pipWindow = Object.assign(new EventTarget(), {
      document: frame.contentDocument!,
      closed: false,
      innerWidth: 480,
      innerHeight: 320,
      resizeTo: () => undefined,
      resizeBy: () => undefined,
      close() {
        pipWindow.closed = true;
        pipWindow.dispatchEvent(new Event('pagehide'));
      },
    });
    vi.stubGlobal('documentPictureInPicture', {
      requestWindow: async () => pipWindow,
    });
    const pipButton = (name: string) =>
      within(pipWindow.document.body).queryByRole('button', { name });
    try {
      makeDock();
      const view = renderDock();
      fireEvent.click(
        screen.getByRole('button', { name: 'openFloatingWindowLabel' }),
      );
      await waitFor(() =>
        expect(pipButton('closeFloatingWindowLabel')).not.toBeNull(),
      );
      expect(pipButton('openSpaceLabel')).not.toBeNull();

      view.rerender(
        <GlobalCallDockOverlay
          useMembers={vi.fn() as never}
          showSpaceButton={false}
        />,
      );
      expect(pipButton('closeFloatingWindowLabel')).not.toBeNull();
      expect(pipButton('openSpaceLabel')).toBeNull();
    } finally {
      cleanup();
      frame.remove();
      vi.unstubAllGlobals();
    }
  });
});

describe('dock: call capture', () => {
  const hasCapture = () =>
    Array.from(document.querySelectorAll('button')).some((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith('callCaptureLabel'),
    );

  it('offers the record menu by default', () => {
    makeDock({ dockMode: 'fullscreen' });
    renderDock();
    expect(hasCapture()).toBe(true);
  });

  it('leaves the record menu out when capture is not offered', () => {
    makeDock({ dockMode: 'fullscreen' });
    render(
      <GlobalCallDockOverlay
        useMembers={vi.fn() as never}
        captureAvailable={false}
      />,
    );
    expect(hasCapture()).toBe(false);
    expect(barLabels()).toContain('callLeave');
  });
});

describe("dock: the call space's accent (#2857)", () => {
  const accent = () =>
    screen
      .getByTestId('global-call-dock')
      .style.getPropertyValue('--space-accent');

  it("is the call space's, and does not change with the space being browsed", () => {
    nav.pathname = '/en/dho/call-space/coherence';
    makeDock({
      activeSpaceSlug: 'call-space',
      pinnedCallSpaceSlug: 'call-space',
    });
    const view = renderDock();
    expect(accent()).toBe('accent-of-call-space');

    nav.pathname = '/en/dho/browsed-space/members';
    view.rerender(<GlobalCallDockOverlay useMembers={vi.fn() as never} />);
    expect(accent()).toBe('accent-of-call-space');
  });

  it('takes the pinned space over the active one', () => {
    makeDock({
      activeSpaceSlug: 'browsed-space',
      pinnedCallSpaceSlug: 'call-space',
    });
    renderDock();
    expect(accent()).toBe('accent-of-call-space');
  });
});
