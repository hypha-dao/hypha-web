// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HumanChatPanelInCallControls,
  type CallFloatingControlsLayout,
} from '../human-chat-panel-in-call-controls';
import { HumanChatPanelCallLayoutMenu } from '../human-chat-panel-call-layout-menu';
import { CALL_SETTINGS_DRAWER_KEY_COMPACT } from '../call-settings-drawer';

/**
 * #2597: the bar is mic, camera, Leave, share and reactions; the set-up controls live in the
 * settings drawer on the right edge (drawn into `drawerHost`). Colour on a glyph says "on"; only
 * Leave has a coloured fill. One call menu is open at a time, the layout picker included.
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/ui', () => ({
  useIsMobile: () => false,
  usePrefersCoarsePointer: () => false,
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

let host: HTMLDivElement;
beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  cleanup();
  host.remove();
});

type Props = ComponentProps<typeof HumanChatPanelInCallControls>;

function baseProps(patch: Partial<Props> = {}): Props {
  return {
    callState: 'connected',
    isMicrophoneMuted: false,
    isLocalVideoMuted: false,
    isScreensharing: false,
    remoteScreenshareActive: false,
    onToggleMic: vi.fn(),
    onToggleCamera: vi.fn(),
    onStartScreenshare: vi.fn(),
    onStopScreenshare: vi.fn(),
    voiceProcessingPreset: 'standard',
    onVoiceProcessingPresetChange: vi.fn(),
    backgroundEffect: {
      effect: { kind: 'none' },
      status: 'idle',
      slow: false,
      supported: true,
      onChange: vi.fn(),
      onMenuOpen: vi.fn(),
      spaceImageSrc: null,
      spaceLogoSrc: null,
      uploads: null,
    },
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
    canSendCallReactions: true,
    localHandRaised: false,
    onSendReaction: vi.fn(),
    onToggleRaiseHand: vi.fn(),
    variant: 'floating',
    ...patch,
  };
}

function floating(
  patch: Partial<CallFloatingControlsLayout> = {},
): CallFloatingControlsLayout {
  return {
    orientation: 'horizontal',
    buttonPx: 40,
    popoverSide: 'top',
    availablePx: 1200,
    drawerHost: host,
    layoutSlot: (
      <HumanChatPanelCallLayoutMenu
        mode="camera"
        value="grid"
        onValueChange={vi.fn()}
        side="left"
      />
    ),
    ...patch,
  };
}

const bar = () => document.querySelector('[data-call-controls-bar]')!;
const drawer = () => host.querySelector('[data-call-settings-drawer]');
const barLabels = () =>
  Array.from(bar().querySelectorAll('button')).map(
    (b) => b.getAttribute('aria-label') ?? '',
  );
const drawerLabels = () =>
  Array.from(host.querySelectorAll('[data-call-settings-panel] button')).map(
    (b) => b.getAttribute('aria-label') ?? '',
  );

describe('bar and settings drawer', () => {
  it('the bar is mic, camera, Leave in the middle, share, reactions; no More, no chevrons', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    expect(barLabels()).toEqual([
      'callControlsMicrophoneUnmutedAria',
      'callControlsCameraOnAria',
      'callLeave',
      'callControlsScreenshareInactiveAria',
      'callReactButtonAria',
    ]);
    expect(
      Array.from(document.querySelectorAll('[data-call-controls-group]')).map(
        (g) => g.getAttribute('data-call-controls-group'),
      ),
    ).toEqual(['media', 'leave', 'share']);
    expect(bar().querySelector('svg.lucide-chevron-up')).toBeNull();
  });

  it('the drawer holds background, recording, settings and layout, in that order', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    expect(drawer()?.getAttribute('data-call-settings-drawer')).toBe('open');
    expect(drawerLabels()).toEqual([
      'callBackgroundEffectLabel',
      expect.stringContaining('callCaptureLabel'),
      'callVoiceProcessingLabel',
      expect.stringContaining('callLayoutPickerLabel'),
    ]);
  });

  it('collapses to a thin tab that keeps the toggle, and remembers it', () => {
    const { unmount } = render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'callSettingsDrawerHide' }),
    );
    expect(drawer()?.getAttribute('data-call-settings-drawer')).toBe('closed');
    expect(host.querySelector('[data-call-settings-panel]')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'callSettingsDrawerShow' })
        .getAttribute('aria-expanded'),
    ).toBe('false');
    unmount();
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    expect(drawer()?.getAttribute('data-call-settings-drawer')).toBe('closed');
  });

  it('starts closed in a small window', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ floating: floating({ compact: true }) })}
      />,
    );
    expect(drawer()?.getAttribute('data-call-settings-drawer')).toBe('closed');
    fireEvent.click(
      screen.getByRole('button', { name: 'callSettingsDrawerShow' }),
    );
    expect(window.localStorage.getItem(CALL_SETTINGS_DRAWER_KEY_COMPACT)).toBe(
      'open',
    );
    expect(drawerLabels()).toContain('callBackgroundEffectLabel');
  });

  it('closing the drawer closes its open menu', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'callBackgroundEffectLabel' }),
    );
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    fireEvent.click(
      screen.getByRole('button', { name: 'callSettingsDrawerHide' }),
    );
    expect(screen.queryAllByRole('menu')).toHaveLength(0);
  });

  it('drawer menus open to the left', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'callVoiceProcessingLabel' }),
    );
    expect(screen.getByRole('menu').className).toContain('right-full');
  });

  it('without a drawer host the own-share bar keeps More', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ drawerHost: null }),
          controlsMode: 'screenshare_essential',
        })}
      />,
    );
    expect(barLabels()).toContain('callControlsMore');
    expect(drawer()).toBeNull();
  });
});

describe('state colours', () => {
  const fill = (el: Element) => el.className;

  it('muted mic and camera off are red glyphs, not red fills; Leave stays the red button', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating(),
          isMicrophoneMuted: true,
          isLocalVideoMuted: true,
        })}
      />,
    );
    const mic = screen.getByRole('button', {
      name: 'callControlsMicrophoneMutedAria',
    });
    const cam = screen.getByRole('button', {
      name: 'callControlsCameraOffAria',
    });
    for (const button of [mic, cam]) {
      expect(fill(button)).not.toMatch(/(^| )bg-rose|(^| )bg-red/);
      expect(button.querySelector('svg')?.getAttribute('class')).toContain(
        'text-rose-400',
      );
    }
    expect(fill(screen.getByRole('button', { name: 'callLeave' }))).toContain(
      'bg-red-600',
    );
  });

  it('sharing is a green glyph without a green fill', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ floating: floating(), isScreensharing: true })}
      />,
    );
    const share = screen.getByRole('button', {
      name: 'callControlsScreenshareActiveAria',
    });
    expect(fill(share)).not.toMatch(/(^| )bg-emerald/);
    expect(share.querySelector('svg')?.getAttribute('class')).toContain(
      'text-emerald-400',
    );
  });

  it.each([
    ['a raised hand', { localHandRaised: true }],
    ['Away', { localAway: true }],
    ['Away with a place in line', { localHandRaised: true, localAway: true }],
  ])('%s makes the reactions glyph yellow', (_name, status) => {
    const { rerender } = render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    const heart = () =>
      screen
        .getByTestId('call-react-trigger')
        .querySelector('svg')
        ?.getAttribute('class');
    expect(heart()).not.toContain('yellow');
    rerender(
      <HumanChatPanelInCallControls
        {...baseProps({ floating: floating(), ...status })}
      />,
    );
    expect(heart()).toContain('text-yellow-300');
  });

  it('recording is an orange glyph with a pulsing dot, no filled button', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating(),
          captureMode: 'recording_with_transcript',
          recordingStatus: 'recording',
        })}
      />,
    );
    const record = host.querySelector(
      '[data-call-settings-panel] button[aria-label^="callCaptureLabel"]',
    )!;
    expect(record.className).not.toMatch(/(^| )bg-rose/);
    expect(record.innerHTML).toContain('orange-400');
    expect(record.innerHTML).toContain('animate-pulse');
  });

  it('background is accent while an effect is on, white otherwise', () => {
    const props = baseProps({ floating: floating() });
    const { rerender } = render(<HumanChatPanelInCallControls {...props} />);
    const icon = () =>
      screen
        .getByRole('button', { name: 'callBackgroundEffectLabel' })
        .querySelector('svg')
        ?.getAttribute('class');
    expect(icon()).toContain('text-white');
    rerender(
      <HumanChatPanelInCallControls
        {...props}
        backgroundEffect={{
          ...props.backgroundEffect!,
          effect: { kind: 'blur' },
        }}
      />,
    );
    expect(icon()).toContain('--space-accent');
  });
});

describe('one menu at a time', () => {
  it('opening the layout picker closes a bar menu, and the other way round', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'callVoiceProcessingLabel' }),
    );
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    const picker = () =>
      host.querySelector<HTMLButtonElement>('[data-call-layout-picker]')!;
    /** The bar stops pointerdown from bubbling: a press on the picker must still close the rest. */
    act(() => {
      fireEvent.pointerDown(picker());
      fireEvent.click(picker());
    });
    expect(document.querySelector('[data-call-layout-menu]')).not.toBeNull();
    expect(screen.getAllByRole('menu')).toHaveLength(1);

    act(() => {
      fireEvent.pointerDown(
        screen.getByRole('button', { name: 'callBackgroundEffectLabel' }),
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'callBackgroundEffectLabel' }),
      );
    });
    expect(document.querySelector('[data-call-layout-menu]')).toBeNull();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
  });

  it('a keyboard open (no pointer) closes the others too', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'callVoiceProcessingLabel' }),
    );
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    fireEvent.keyDown(host.querySelector('[data-call-layout-picker]')!, {
      key: 'Enter',
    });
    expect(document.querySelector('[data-call-layout-menu]')).not.toBeNull();
    expect(screen.getAllByRole('menu')).toHaveLength(1);
  });
});
