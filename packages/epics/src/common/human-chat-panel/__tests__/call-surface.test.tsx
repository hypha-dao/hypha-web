// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { Room } from 'livekit-client';
import { Track } from 'livekit-client';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallSurface } from '../call-surface';
import {
  FakeRoom,
  installFakeMediaEnvironment,
  type SrcObjectLog,
} from './fake-livekit-room';

/**
 * #2597 Step C: the call surface (stage + floating chrome). Its chrome must never remount tiles:
 * moving the bar, fading it and changing the window keep every `<video>` and its binding.
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/ui', () => ({
  useIsMobile: () => false,
  usePrefersCoarsePointer: () => false,
  Skeleton: () => null,
  Button: (props: ComponentProps<'button'>) => <button {...props} />,
  AlertDialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="alertdialog">{children}</div> : null,
  AlertDialogCancel: ({ children }: { children: ReactNode }) => (
    <button type="button">{children}</button>
  ),
  AlertDialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
  AlertDialogFooter: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  AlertDialogTitle: ({ children }: { children: ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    usePersonBySub: () => ({ person: null, isLoading: false }),
    useUserPrivyIdByMatrixId: () => ({ privyUserId: undefined }),
  };
});

const ME = '@me:hypha.test';

let media: SrcObjectLog;
beforeEach(() => {
  media = installFakeMediaEnvironment();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  media.restore();
});

type SurfaceProps = ComponentProps<typeof CallSurface>;

function setup(patch: Partial<SurfaceProps> = {}) {
  const room = new FakeRoom(`${ME}:tab-me`);
  const ana = room.addRemote('@ana:hypha.test:tab-a', 'PA_ana');
  ana.publish(Track.Source.Camera, 'ana-cam');
  ana.publish(Track.Source.Microphone, 'ana-mic');
  room.localParticipant.publish(Track.Source.Camera, 'me-cam');
  room.localParticipant.publish(Track.Source.Microphone, 'me-mic');
  const onPlacementChange = vi.fn();
  const props: SurfaceProps = {
    mode: 'dock',
    coarsePointer: false,
    placement: 'bottom',
    onPlacementChange,
    header: <div data-testid="surface-header">header</div>,
    stage: {
      client: null,
      roomId: '!room:hypha.test',
      liveKitRoom: room as unknown as Room,
      callKind: 'video',
      isLocalVideoMuted: false,
      isMicrophoneMuted: false,
      isScreensharing: false,
      callState: 'connected',
      feedVersion: 0,
      activeSpeakerKey: null,
      currentUserId: ME,
      resolveMemberLabel: (id) => id ?? '',
    },
    controls: {
      callState: 'connected',
      isMicrophoneMuted: false,
      isLocalVideoMuted: false,
      isScreensharing: false,
      onToggleMic: vi.fn(),
      onToggleCamera: vi.fn(),
      onStartScreenshare: vi.fn(),
      onStopScreenshare: vi.fn(),
      voiceProcessingPreset: 'standard',
      onVoiceProcessingPresetChange: vi.fn(),
      captureMode: 'none',
      capturePreference: 'transcript_only',
      capturePreferenceSelected: false,
      onCapturePreferenceChange: vi.fn(),
      onStartCapture: vi.fn(),
      onPauseCapture: vi.fn(),
      onResumeCapture: vi.fn(),
      onStopCapture: vi.fn(),
      recordingStatus: 'idle',
      recordingError: null,
      onLeave: vi.fn(),
    },
    ...patch,
  };
  const view = render(<CallSurface {...props} />);
  const update = (next: Partial<SurfaceProps>) => {
    Object.assign(props, next);
    view.rerender(<CallSurface {...props} />);
  };
  return { room, props, update, onPlacementChange };
}

const surface = () => document.querySelector('[data-call-surface]')!;
const videos = () =>
  Array.from(document.querySelectorAll<HTMLVideoElement>('video'));

function expectSameVideos(before: HTMLVideoElement[], counts: number[]) {
  const after = videos();
  expect(after).toHaveLength(before.length);
  after.forEach((node, i) => {
    expect(node === before[i]).toBe(true);
    expect(media.total(node)).toBe(counts[i]);
  });
}

describe('call surface chrome', () => {
  it('floats the header and the bar over the stage, Leave in the bar', () => {
    setup();
    expect(surface().getAttribute('data-call-surface')).toBe('dock');
    expect(screen.getByTestId('surface-header')).toBeTruthy();
    const bar = document.querySelector('[data-call-controls-bar]')!;
    expect(bar.querySelector('[aria-label="callLeave"]')).not.toBeNull();
    expect(
      document
        .querySelector('[data-call-controls-placement]')!
        .getAttribute('data-call-controls-placement'),
    ).toBe('bottom');
    expect(videos()).toHaveLength(2);
  });

  it('the grip menu is the keyboard path to another edge: top or bottom docked', () => {
    const { onPlacementChange } = setup();
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMoveLabel' }),
    );
    const items = screen
      .getAllByRole('menuitemradio')
      .map((item) => item.textContent);
    expect(items).toEqual([
      'callControlsPlacementBottom',
      'callControlsPlacementTop',
    ]);
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: 'callControlsPlacementTop' }),
    );
    expect(onPlacementChange).toHaveBeenCalledWith('top');
  });

  it('offers every edge in the large views and lays the bar out vertically on a side', () => {
    const { update } = setup({ mode: 'max' });
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMoveLabel' }),
    );
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(4);
    update({ placement: 'left' });
    expect(
      document
        .querySelector('[data-call-controls-bar]')!
        .getAttribute('data-call-controls-bar'),
    ).toBe('vertical');
  });

  it('a stored side edge falls back to the bottom docked; phone and own-share panel have no grip', () => {
    const { update } = setup({ placement: 'right' });
    expect(
      document
        .querySelector('[data-call-controls-placement]')!
        .getAttribute('data-call-controls-placement'),
    ).toBe('bottom');
    update({ mode: 'phone', coarsePointer: true });
    expect(
      screen.queryByRole('button', { name: 'callControlsMoveLabel' }),
    ).toBeNull();
    update({ mode: 'sharePanel', coarsePointer: false });
    expect(
      screen.queryByRole('button', { name: 'callControlsMoveLabel' }),
    ).toBeNull();
    /** The own-share panel keeps its bar in flow (measured, not floating). */
    expect(
      document
        .querySelector('[data-call-controls-placement]')!
        .getAttribute('data-call-controls-placement'),
    ).toBe('inline');
  });
});

describe('call surface auto-hide', () => {
  const hidden = () => surface().hasAttribute('data-call-chrome-hidden');

  it('hides after 3 s idle in the large views; a key brings it back', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    expect(hidden()).toBe(false);
    act(() => vi.advanceTimersByTime(2_900));
    expect(hidden()).toBe(false);
    act(() => vi.advanceTimersByTime(200));
    expect(hidden()).toBe(true);
    act(() => {
      fireEvent.keyDown(document, { key: 'Tab' });
    });
    expect(hidden()).toBe(false);
  });

  it('never hides docked, on a touch screen, or while something needs an answer', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'dock' });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
    update({ mode: 'fullscreen', coarsePointer: true });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
    update({ coarsePointer: false, holdChromeVisible: true });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
  });

  it('does not hide while a menu of the bar is open', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMoveLabel' }),
    );
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
  });

  it('does not hide while focus is inside the chrome', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    act(() => {
      screen.getByRole('button', { name: 'callLeave' }).focus();
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
  });
});

describe('call surface auto-hide after a mouse', () => {
  const hidden = () => surface().hasAttribute('data-call-chrome-hidden');

  it('hides although a mouse click left focus on a control', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    const leave = screen.getByRole('button', { name: 'callLeave' });
    act(() => {
      fireEvent.pointerDown(leave);
      leave.focus();
    });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
  });

  it('hides after a notice went away under the pointer', () => {
    vi.useFakeTimers();
    const { update } = setup({
      mode: 'max',
      banners: <div data-testid="notice">notice</div>,
    });
    act(() => {
      fireEvent.pointerEnter(screen.getByTestId('notice').parentElement!);
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
    update({ banners: undefined });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
  });
});

describe('call surface in another window', () => {
  it('observes again when the own-share panel moves between the page and the PiP', () => {
    const { update } = setup({ mode: 'sharePanel', inPip: true });
    const observed = vi.fn();
    class RecordingObserver {
      observe(el: Element) {
        observed(el);
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', RecordingObserver);
    try {
      update({ inPip: false });
      expect(observed).toHaveBeenCalledWith(surface());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('call surface chrome never remounts media', () => {
  it('moving the bar, fading it and bringing it back keep every video node and binding', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'max' });
    const before = videos();
    const counts = before.map((el) => media.total(el));
    expect(before.length).toBe(2);
    for (const placement of ['top', 'left', 'right', 'bottom'] as const) {
      update({ placement });
      expectSameVideos(before, counts);
    }
    act(() => vi.advanceTimersByTime(3_100));
    expect(surface().hasAttribute('data-call-chrome-hidden')).toBe(true);
    expectSameVideos(before, counts);
    act(() => {
      fireEvent.pointerMove(surface());
    });
    expect(surface().hasAttribute('data-call-chrome-hidden')).toBe(false);
    expectSameVideos(before, counts);
  });

  it('dock -> maximized -> full screen -> PiP -> phone keep every video node and binding', () => {
    const { update } = setup({ mode: 'dock' });
    const before = videos();
    const counts = before.map((el) => media.total(el));
    for (const mode of ['max', 'fullscreen', 'pip', 'phone', 'dock'] as const) {
      update({ mode, coarsePointer: mode === 'phone' });
      expectSameVideos(before, counts);
    }
  });

  it('notices appearing over the stage and a reserved side panel keep every video node', () => {
    const { update } = setup({ mode: 'max' });
    const before = videos();
    const counts = before.map((el) => media.total(el));
    update({ banners: <div role="status">notice</div> });
    expectSameVideos(before, counts);
    update({ reservedRight: 320, reservedContent: <div>panel</div> });
    expectSameVideos(before, counts);
    update({ banners: undefined, reservedRight: 0 });
    expectSameVideos(before, counts);
  });
});
