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
import { CallSurface, CallSurfaceHeader } from '../call-surface';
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

/** Baseline of every stability test: both camera tiles really bound before anything changes. */
function boundVideosBaseline() {
  const before = videos();
  expect(before).toHaveLength(2);
  before.forEach((el) => expect(el.srcObject).not.toBeNull());
  const counts = before.map((el) => media.total(el));
  return { before, counts };
}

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

  it('offers bottom, top and left in the large views (the right edge is the settings drawer) and lays the bar out vertically on a side', () => {
    const { update } = setup({ mode: 'max' });
    fireEvent.click(
      screen.getByRole('button', { name: 'callControlsMoveLabel' }),
    );
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(3);
    update({ placement: 'left' });
    expect(
      document
        .querySelector('[data-call-controls-bar]')!
        .getAttribute('data-call-controls-bar'),
    ).toBe('vertical');
  });

  it('a stored right edge (the drawer) falls back to the bottom, also in the large views', () => {
    setup({ mode: 'max', placement: 'right' });
    expect(
      document
        .querySelector('[data-call-controls-placement]')!
        .getAttribute('data-call-controls-placement'),
    ).toBe('bottom');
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

  it('an own-status change (wakeKey) brings the hidden chrome back and restarts the timer (#2863)', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'max', wakeKey: 0 });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
    update({ wakeKey: 1 });
    expect(hidden()).toBe(false);
    act(() => vi.advanceTimersByTime(2_900));
    expect(hidden()).toBe(false);
    act(() => vi.advanceTimersByTime(200));
    expect(hidden()).toBe(true);
  });

  it('does not wake on the first render, and an unchanged wakeKey does not wake', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'max', wakeKey: 4 });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
    update({ wakeKey: 4 });
    expect(hidden()).toBe(true);
  });

  it('a wakeKey change where the chrome never hides changes nothing (phone)', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'phone', wakeKey: 0 });
    update({ wakeKey: 1 });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
  });

  it('hides docked and in the PiP too on a fine pointer; never on a phone', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'dock' });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
    act(() => {
      fireEvent.pointerMove(surface());
    });
    expect(hidden()).toBe(false);
    update({ mode: 'pip' });
    act(() => vi.advanceTimersByTime(3_100));
    expect(hidden()).toBe(true);
    update({ mode: 'phone', coarsePointer: true });
    act(() => vi.advanceTimersByTime(10_000));
    expect(hidden()).toBe(false);
  });

  it('never hides on a touch screen, or while something needs an answer', () => {
    vi.useFakeTimers();
    const { update } = setup({ mode: 'dock', coarsePointer: true });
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
    const { before, counts } = boundVideosBaseline();
    for (const placement of ['top', 'left', 'bottom'] as const) {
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
    const { before, counts } = boundVideosBaseline();
    for (const mode of ['max', 'fullscreen', 'pip', 'phone', 'dock'] as const) {
      update({ mode, coarsePointer: mode === 'phone' });
      expectSameVideos(before, counts);
    }
  });

  it('notices appearing over the stage and a reserved side panel keep every video node', () => {
    const { update } = setup({ mode: 'max' });
    const { before, counts } = boundVideosBaseline();
    update({ banners: <div role="status">notice</div> });
    expectSameVideos(before, counts);
    update({ reservedRight: 320, reservedContent: <div>panel</div> });
    expectSameVideos(before, counts);
    update({ banners: undefined, reservedRight: 0 });
    expectSameVideos(before, counts);
  });
});

/** A pointer event with the fields the grip reads (jsdom has no `PointerEvent`). */
function pointer(
  el: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  init: { id: number; x: number; y: number },
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: init.x,
    clientY: init.y,
  });
  Object.defineProperty(event, 'pointerId', { value: init.id });
  fireEvent(el, event);
}

describe('call surface: hidden chrome, grip keyboard and drag, menus inside the call', () => {
  const grip = () =>
    screen.getByRole('button', { name: 'callControlsMoveLabel' });

  it('hidden chrome takes no clicks anywhere inside it, focus still wakes it', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    const wrap = document.querySelector<HTMLElement>(
      '[data-call-controls-placement]',
    )!;
    expect(wrap.className).not.toContain('[&_*]:pointer-events-none');
    act(() => vi.advanceTimersByTime(3_100));
    expect(surface().hasAttribute('data-call-chrome-hidden')).toBe(true);
    /** The bar itself is `pointer-events-auto`: the descendants are forced off too. */
    expect(wrap.className).toContain('[&_*]:pointer-events-none');
    act(() => {
      fireEvent.keyDown(document, { key: 'Tab' });
      screen.getByRole('button', { name: 'callLeave' }).focus();
    });
    expect(surface().hasAttribute('data-call-chrome-hidden')).toBe(false);
    expect(wrap.className).not.toContain('[&_*]:pointer-events-none');
  });

  it('grip menu from the keyboard: Enter opens on the selected edge, arrows move, Escape returns to the grip, Tab closes', () => {
    setup({ mode: 'max' });
    act(() => grip().focus());
    fireEvent.keyDown(grip(), { key: 'Enter' });
    const items = screen.getAllByRole('menuitemradio');
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemradio', {
        name: 'callControlsPlacementBottom',
      }),
    );
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[items.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(grip());
    fireEvent.keyDown(grip(), { key: ' ' });
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('grip menu opened by a click: Enter on the grip moves focus in, and a later click open does not steal focus', () => {
    setup({ mode: 'max' });
    act(() => grip().focus());
    fireEvent.click(grip());
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(grip());
    fireEvent.keyDown(grip(), { key: 'Enter' });
    expect(document.activeElement).toBe(
      screen.getByRole('menuitemradio', {
        name: 'callControlsPlacementBottom',
      }),
    );
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(grip());
    /** No stale "focus on open" flag: a mouse open keeps focus on the grip. */
    fireEvent.click(grip());
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(document.activeElement).toBe(grip());
  });

  it('a cancelled drag of the grip saves nothing and does not swallow the next click', () => {
    const { onPlacementChange } = setup({ mode: 'max' });
    const g = grip();
    pointer(g, 'pointerdown', { id: 7, x: 600, y: 700 });
    pointer(g, 'pointermove', { id: 7, x: 10, y: 300 });
    pointer(g, 'pointercancel', { id: 7, x: 10, y: 300 });
    expect(onPlacementChange).not.toHaveBeenCalled();
    expect(document.querySelector('[data-call-controls-drop-edge]')).toBeNull();
    fireEvent.click(g);
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('a successful drag still saves the edge on pointer up', () => {
    const { onPlacementChange } = setup({ mode: 'max' });
    const g = grip();
    pointer(g, 'pointerdown', { id: 3, x: 600, y: 700 });
    pointer(g, 'pointermove', { id: 3, x: 10, y: 300 });
    pointer(g, 'pointerup', { id: 3, x: 10, y: 300 });
    expect(onPlacementChange).toHaveBeenCalledTimes(1);
    /** The click that ends a drag does not open the menu. */
    fireEvent.click(g);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a bar menu cut by a narrow surface moves sideways back inside it; one that fits keeps its place', async () => {
    const original = Element.prototype.getBoundingClientRect;
    let menuLeft = -40;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.getAttribute('role') === 'menu') {
        const current =
          Number.parseFloat((this as HTMLElement).style.marginLeft) || 0;
        const left = menuLeft + current;
        return {
          left,
          right: left + 200,
          top: 300,
          bottom: 400,
          width: 200,
          height: 100,
          x: left,
          y: 300,
          toJSON() {},
        } as DOMRect;
      }
      return {
        left: 0,
        right: 320,
        top: 0,
        bottom: 640,
        width: 320,
        height: 640,
        x: 0,
        y: 0,
        toJSON() {},
      } as DOMRect;
    };
    try {
      setup({ mode: 'dock' });
      /** The clamp runs from a MutationObserver (a microtask). */
      const flush = () => act(async () => {});
      fireEvent.click(grip());
      await flush();
      expect(screen.getByRole('menu').style.marginLeft).toBe('48px');
      fireEvent.click(grip());
      menuLeft = 40;
      fireEvent.click(grip());
      await flush();
      expect(screen.getByRole('menu').style.marginLeft).toBe('');
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });

  it('the chrome reserves no band: tiles keep the whole canvas with or without the bar, in every window', () => {
    const proto = HTMLElement.prototype;
    const width = Object.getOwnPropertyDescriptor(proto, 'offsetWidth')!;
    const height = Object.getOwnPropertyDescriptor(proto, 'offsetHeight')!;
    const barPx = (el: HTMLElement, px: number) =>
      el.hasAttribute('data-call-controls-bar') ? px : 0;
    Object.defineProperty(proto, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return barPx(this, 400);
      },
    });
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return barPx(this, 48);
      },
    });
    const boxes = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>('[data-call-tile]'),
      ).map((el) => [el.style.top, el.style.height].join(' '));
    try {
      for (const mode of ['max', 'fullscreen', 'dock', 'pip'] as const) {
        setup({ mode, controls: null });
        const withoutBar = boxes();
        cleanup();
        const { update } = setup({ mode, placement: 'top' });
        expect(boxes()).toEqual(withoutBar);
        update({ placement: 'bottom' });
        expect(boxes()).toEqual(withoutBar);
        cleanup();
      }
    } finally {
      Object.defineProperty(proto, 'offsetWidth', width);
      Object.defineProperty(proto, 'offsetHeight', height);
    }
  });
});

describe('call surface floating header', () => {
  const header = (draggable = false, onDragStart = vi.fn()) => (
    <CallSurfaceHeader
      title="Call 3"
      draggable={draggable}
      onDragStart={onDragStart}
      actions={
        <button type="button" data-no-dock-drag aria-label="expandLabel">
          x
        </button>
      }
    />
  );

  it('floats as a title chip and a window-tools group, no full-width strip', () => {
    setup({ mode: 'max', header: header() });
    const root = document.querySelector('[data-call-surface-header]')!;
    expect(root.getAttribute('data-call-surface-header')).toBe('floating');
    expect(root.className).toContain('pointer-events-none');
    expect(root.className).not.toContain('bg-black');
    const title = document.querySelector('[data-call-surface-glass="title"]')!;
    const tools = document.querySelector('[data-call-surface-glass="tools"]')!;
    expect(title.textContent).toBe('Call 3');
    expect(tools.querySelector('[aria-label="expandLabel"]')).not.toBeNull();
    for (const piece of [title, tools]) {
      expect(piece.className).toContain('bg-black/45');
      expect(piece.className).toContain('backdrop-blur-md');
      expect(piece.className).toContain('border-white/12');
    }
  });

  it('a tools group with nothing in it renders no pill (phone before the own status exists)', () => {
    setup({
      mode: 'phone',
      header: <CallSurfaceHeader title="Call 3" actions={<>{null}</>} />,
    });
    const tools = document.querySelector('[data-call-surface-glass="tools"]')!;
    expect(tools.childElementCount).toBe(0);
    expect(tools.className).toContain('empty:hidden');
  });

  it('the dock drags by its top zone and the title chip', () => {
    const onDragStart = vi.fn();
    setup({ mode: 'dock', header: header(true, onDragStart) });
    const zone = document.querySelector<HTMLElement>(
      '[data-call-surface-drag-zone]',
    )!;
    expect(zone.className).toContain('pointer-events-auto');
    fireEvent.pointerDown(zone);
    fireEvent.pointerDown(
      document.querySelector('[data-call-surface-glass="title"]')!,
    );
    expect(onDragStart).toHaveBeenCalledTimes(2);
  });

  it('the chips stay clickable over the drag zone, and under the title and tools', () => {
    setup({
      mode: 'dock',
      header: header(true),
      topChips: <button type="button">chip</button>,
    });
    const zone = document.querySelector<HTMLElement>(
      '[data-call-surface-drag-zone]',
    )!;
    const chips = document.querySelector<HTMLElement>(
      '[data-call-surface-recording]',
    )!;
    expect(Number(zone.style.zIndex)).toBeLessThan(Number(chips.style.zIndex));
    expect(Number(chips.style.zIndex)).toBeLessThan(30);
    for (const piece of document.querySelectorAll(
      '[data-call-surface-glass]',
    )) {
      expect(piece.className).toContain('z-30');
    }
    /** A z-index on the header's wrapper would lift the drag zone over the chips again. */
    const wrapper = zone.parentElement!.parentElement!;
    expect(wrapper.className).not.toMatch(/(^| )z-/);
  });

  it('the own-share panel keeps the header strip in flow', () => {
    setup({ mode: 'sharePanel', header: header() });
    expect(
      document
        .querySelector('[data-call-surface-header]')!
        .getAttribute('data-call-surface-header'),
    ).toBe('');
    expect(document.querySelector('[data-call-surface-glass]')).toBeNull();
  });

  it('a top bar that does not fit between the header pieces keeps the centre; the header moves under it', () => {
    const proto = HTMLElement.prototype;
    const width = Object.getOwnPropertyDescriptor(proto, 'offsetWidth')!;
    const height = Object.getOwnPropertyDescriptor(proto, 'offsetHeight')!;
    const rect = Element.prototype.getBoundingClientRect;
    let barW = 200;
    Object.defineProperty(proto, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-call-controls-bar') ? barW : 0;
      },
    });
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-call-controls-bar') ? 40 : 0;
      },
    });
    /** A 640 px wide surface: title chip 8..128, tools 552..632. */
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const glass = this.getAttribute('data-call-surface-glass');
      const box =
        glass === 'title'
          ? { x: 8, y: 8, w: 120, h: 28 }
          : glass === 'tools'
          ? { x: 552, y: 8, w: 80, h: 28 }
          : { x: 0, y: 0, w: 640, h: 360 };
      return {
        x: box.x,
        y: box.y,
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        right: box.x + box.w,
        bottom: box.y + box.h,
        toJSON: () => ({}),
      } as DOMRect;
    };
    const headerWrap = () =>
      document.querySelector<HTMLElement>('[data-call-surface-header]')!
        .parentElement!;
    try {
      const { update } = setup({
        mode: 'max',
        placement: 'top',
        header: header(),
      });
      /** 200 px bar centred: 220..420, clear of both pieces. */
      expect(headerWrap().style.top).toBe('0px');
      barW = 480;
      update({ placement: 'bottom' });
      update({ placement: 'top' });
      /** 480 px bar centred: 80..560 overlaps both: the header goes under the bar. */
      expect(
        headerWrap().hasAttribute('data-call-surface-header-below-bar'),
      ).toBe(true);
      expect(headerWrap().style.top).toBe('44px');
      update({ placement: 'bottom' });
      expect(headerWrap().style.top).toBe('0px');
    } finally {
      Object.defineProperty(proto, 'offsetWidth', width);
      Object.defineProperty(proto, 'offsetHeight', height);
      Element.prototype.getBoundingClientRect = rect;
    }
  });
});

describe('call surface settings drawer', () => {
  const drawerState = () =>
    document
      .querySelector('[data-call-settings-drawer]')
      ?.getAttribute('data-call-settings-drawer');

  beforeEach(() => window.localStorage.clear());

  it('draws the drawer on the right edge: open in the large views, a closed tab in the dock', () => {
    setup({ mode: 'max' });
    expect(drawerState()).toBe('open');
    expect(
      surface().querySelector('[data-call-settings-drawer-host]'),
    ).not.toBeNull();
    cleanup();
    setup({ mode: 'dock' });
    expect(drawerState()).toBe('closed');
  });

  it("opens the layout picker towards the drawer's inside (left)", () => {
    const layoutControl = vi.fn(() => <span data-testid="layout" />);
    setup({ mode: 'max', layoutControl });
    expect(layoutControl).toHaveBeenCalled();
    expect(layoutControl.mock.calls.at(-1)).toEqual([
      expect.objectContaining({ side: 'left' }),
    ]);
  });

  it('the own-share panel has no drawer; its bar keeps More', () => {
    setup({ mode: 'sharePanel' });
    expect(document.querySelector('[data-call-settings-drawer]')).toBeNull();
  });

  it('opening and closing the drawer keeps every video node and binding', () => {
    setup({ mode: 'max' });
    const { before, counts } = boundVideosBaseline();
    fireEvent.click(
      screen.getByRole('button', { name: 'callSettingsDrawerHide' }),
    );
    expect(drawerState()).toBe('closed');
    expectSameVideos(before, counts);
    fireEvent.click(
      screen.getByRole('button', { name: 'callSettingsDrawerShow' }),
    );
    expect(drawerState()).toBe('open');
    expectSameVideos(before, counts);
  });

  it('fades with the rest of the chrome and the open drawer toggle does not hold it up', () => {
    vi.useFakeTimers();
    setup({ mode: 'max' });
    act(() => vi.advanceTimersByTime(3_100));
    expect(surface().hasAttribute('data-call-chrome-hidden')).toBe(true);
    expect(
      surface()
        .querySelector('[data-call-settings-drawer-host]')!
        .className.includes('opacity-0'),
    ).toBe(true);
  });
});
