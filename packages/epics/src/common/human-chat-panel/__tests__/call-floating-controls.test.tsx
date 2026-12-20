// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HumanChatPanelInCallControls,
  type CallFloatingControlsLayout,
} from '../human-chat-panel-in-call-controls';

/**
 * #2597 Step C: the floating bar of the call surface, rendered. Replaces the source-text checks of
 * the old docked toolbar (`call-regression-manual-gates.test.ts`): groups, own-share essentials,
 * PiP menus and button footprints are asserted on what renders.
 */

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const viewport = { mobile: false, coarse: false };
vi.mock('@hypha-platform/ui', () => ({
  useIsMobile: () => viewport.mobile,
  usePrefersCoarsePointer: () => viewport.coarse,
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

beforeEach(() => {
  viewport.mobile = false;
  viewport.coarse = false;
});
afterEach(() => cleanup());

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
    cameraDevice: {
      devices: [],
      selectedDeviceId: null,
      switching: false,
      onSelect: vi.fn(),
      onMenuOpen: vi.fn(),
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
    ...patch,
  };
}

const bar = () => document.querySelector('[data-call-controls-bar]')!;
const groupIds = () =>
  Array.from(document.querySelectorAll('[data-call-controls-group]')).map((g) =>
    g.getAttribute('data-call-controls-group'),
  );
const barButtonLabels = () =>
  Array.from(bar().querySelectorAll('button')).map(
    (b) => b.getAttribute('aria-label') ?? '',
  );

describe('floating call bar', () => {
  it('groups by purpose, with a hairline between groups, Leave last', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    expect(groupIds()).toEqual(['media', 'share', 'tools', 'leave']);
    expect(
      document.querySelectorAll('[data-call-controls-hairline]'),
    ).toHaveLength(3);
    const labels = barButtonLabels();
    expect(labels[0]).toBe('callControlsMicrophoneUnmutedAria');
    expect(labels[1]).toBe('callControlsCameraOnAria');
    expect(labels).toContain('callBackgroundEffectLabel');
    expect(labels).toContain('callControlsScreenshareInactiveAria');
    expect(labels).toContain('callReactButtonAria');
    expect(labels.at(-1)).toBe('callLeave');
    /** The react trigger comes before Leave (WCUX-REACT). */
    expect(labels.indexOf('callReactButtonAria')).toBeLessThan(
      labels.indexOf('callLeave'),
    );
    /** Nothing overflowed: no More button. */
    expect(labels).not.toContain('callControlsMore');
  });

  it('puts the layout picker in the share group and the grip first', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({
            layoutSlot: <button type="button" aria-label="layout-slot" />,
            gripSlot: <button type="button" aria-label="grip-slot" />,
          }),
        })}
      />,
    );
    const share = document.querySelector('[data-call-controls-group="share"]')!;
    expect(share.querySelector('[aria-label="layout-slot"]')).not.toBeNull();
    expect(barButtonLabels()[0]).toBe('grip-slot');
  });

  it('uses explicit round 40/36/32/44 px buttons (the spacing tokens are remapped)', () => {
    for (const px of [40, 36, 32, 44] as const) {
      render(
        <HumanChatPanelInCallControls
          {...baseProps({ floating: floating({ buttonPx: px }) })}
        />,
      );
      const mic = screen.getByRole('button', {
        name: 'callControlsMicrophoneUnmutedAria',
      });
      expect(mic.className).toContain(`h-[${px}px]`);
      expect(mic.className).toContain(`w-[${px}px]`);
      expect(mic.className).toContain('rounded-full');
      const leave = screen.getByRole('button', { name: 'callLeave' });
      expect(leave.className).toContain(`h-[${px}px]`);
      /** Menu triggers (capture, settings, reactions) share the round footprint. */
      for (const trigger of [
        screen.getByRole('button', { name: /^callCaptureLabel/ }),
        screen.getByRole('button', { name: 'callSettingsLabel' }),
        screen.getByTestId('call-react-trigger'),
      ]) {
        expect(trigger.className).toContain(`h-[${px}px]`);
        expect(trigger.className).toContain('rounded-full');
      }
      cleanup();
    }
  });

  it('a narrow window keeps the button that stops the own share', () => {
    viewport.mobile = true;
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ isScreensharing: true, floating: floating() })}
      />,
    );
    expect(barButtonLabels()).toContain('callControlsScreenshareActiveAria');
  });

  it('own share: mic, camera, share, More and Leave; record, settings and background in More (#2707)', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          isScreensharing: true,
          controlsMode: 'screenshare_essential',
          floating: floating({ buttonPx: 36, availablePx: 224 - 8 }),
        })}
      />,
    );
    const labels = barButtonLabels();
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
    expect(labels).not.toContain('callSettingsLabel');
    expect(labels).not.toContain('callBackgroundEffectLabel');
    /** Leave is never cut off: it is a button of the bar, not a More item. */
    expect(labels.at(-1)).toBe('callLeave');
    /** 224 px: the hairlines give way first. */
    expect(bar().hasAttribute('data-call-controls-tight')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('callCaptureLabel');
    expect(menu.textContent).toContain('callVoiceProcessingLabel');
    expect(menu.textContent).toContain('callBackgroundEffectLabel');
    expect(menu.textContent).not.toContain('callLeave');
  });

  it('a narrow PiP moves background and record into More, keeps settings and Leave', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 32, availablePx: 312, pip: true }),
        })}
      />,
    );
    /** The same groups as the docked bar. */
    expect(groupIds()).toEqual(['media', 'share', 'tools', 'leave']);
    const labels = barButtonLabels();
    expect(labels).not.toContain('callBackgroundEffectLabel');
    expect(labels.some((l) => l.startsWith('callCaptureLabel'))).toBe(false);
    expect(labels).toContain('callSettingsLabel');
    expect(labels).toContain('callControlsMore');
    expect(labels.at(-1)).toBe('callLeave');
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('callCaptureLabel');
    expect(menu.textContent).toContain('callBackgroundEffectLabel');
    /** PiP menus are fixed to the window and clamp to its width. */
    expect(menu.className).toContain('fixed');
    expect(menu.className).toContain('-translate-x-1/2');
    expect(menu.className).toContain('w-[calc(100dvw-1rem)]');
  });

  it('the react menu in the PiP is fixed to the window and clamped to its width', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 32, availablePx: 448, pip: true }),
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('call-react-trigger'));
    const panel = screen.getByTestId('call-react-popover-content');
    expect(panel.className).toContain('fixed');
    expect(panel.className).toContain('-translate-x-1/2');
    expect(panel.className).toContain('calc(100dvw-1rem)');
  });

  it('when even reactions do not fit, More keeps raise hand', () => {
    const onToggleRaiseHand = vi.fn();
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          onToggleRaiseHand,
          floating: floating({ buttonPx: 36, availablePx: 230 }),
        })}
      />,
    );
    expect(barButtonLabels()).not.toContain('callReactButtonAria');
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /callRaiseHand/ }));
    expect(onToggleRaiseHand).toHaveBeenCalledTimes(1);
  });

  it('opens menus into the call: above a bottom bar, below a top bar, beside a side bar', () => {
    const cases: Array<[CallFloatingControlsLayout['popoverSide'], string]> = [
      ['top', 'bottom-full'],
      ['bottom', 'top-full'],
      ['right', 'left-full'],
      ['left', 'right-full'],
    ];
    for (const [side, expected] of cases) {
      render(
        <HumanChatPanelInCallControls
          {...baseProps({
            floating: floating({
              popoverSide: side,
              orientation:
                side === 'left' || side === 'right' ? 'vertical' : 'horizontal',
            }),
          })}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'callSettingsLabel' }),
      );
      expect(screen.getByRole('menu').className).toContain(expected);
      fireEvent.click(screen.getByTestId('call-react-trigger'));
      expect(
        screen.getByTestId('call-react-popover-content').className,
      ).toContain(expected);
      cleanup();
    }
  });

  it('a side bar stacks its groups vertically', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ orientation: 'vertical', popoverSide: 'right' }),
        })}
      />,
    );
    expect(bar().className).toContain('flex-col');
    expect(bar().getAttribute('data-call-controls-bar')).toBe('vertical');
  });

  it('phone: mic, camera, reactions, More (devices, background) and Leave; no share', () => {
    viewport.mobile = true;
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 44, availablePx: 374 }),
        })}
      />,
    );
    const labels = barButtonLabels();
    expect(labels).not.toContain('callControlsScreenshareInactiveAria');
    expect(labels).toContain('callReactButtonAria');
    expect(labels).toContain('callControlsMore');
    expect(labels.at(-1)).toBe('callLeave');
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('callCameraLabel');
    expect(menu.textContent).toContain('callBackgroundEffectLabel');
    expect(menu.textContent).not.toContain('callCaptureLabel');
  });

  it('closes the other menus when one opens', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'callSettingsLabel' }));
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('call-react-trigger'));
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(screen.getByTestId('call-react-popover-content')).toBeTruthy();
  });

  it('reactions overflow last; More then offers the full reaction picker and raise hand', () => {
    const onToggleAway = vi.fn();
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          onToggleAway,
          floating: floating({ buttonPx: 36, availablePx: 230 }),
        })}
      />,
    );
    expect(screen.queryByTestId('call-react-trigger')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    expect(
      screen.getByRole('menuitem', { name: /callRaiseHand/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'callReactButton' }));
    /** More closes; the menu opens with emoji, moods and statuses. */
    const panel = screen.getByTestId('call-react-popover-content');
    expect(screen.getAllByRole('menu')).toEqual([panel]);
    expect(screen.getByTestId('call-mood-button-energized')).toBeTruthy();
    expect(screen.getByTestId('call-raise-hand-button')).toBeTruthy();
    fireEvent.click(screen.getByTestId('call-away-button'));
    expect(onToggleAway).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('call-react-popover-content')).toBeNull();
  });

  describe('the reactions menu', () => {
    const open = (
      props: Partial<ComponentProps<typeof HumanChatPanelInCallControls>> = {},
    ) => {
      render(
        <HumanChatPanelInCallControls
          {...baseProps({ floating: floating(), ...props })}
        />,
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'callReactButtonAria' }),
      );
      return screen.getByRole('menu', { name: 'callReactButton' });
    };
    const buttons = (panel: HTMLElement) =>
      [...panel.querySelectorAll('button')].map((button) => button.textContent);
    /** By role and name, so the tests fail if an item loses its menu role. */
    const moodItem = (mood: string) =>
      screen.getByRole('menuitemcheckbox', {
        name: new RegExp(`callReact${mood[0]!.toUpperCase()}${mood.slice(1)}`),
      }) as HTMLButtonElement;
    const attentionItem = (label: 'callRaiseHand' | 'callLowerHand') =>
      screen.getByRole('menuitemcheckbox', { name: new RegExp(label) });
    const awayItem = (label: 'callReactAway' | 'callReactImBack') =>
      screen.getByRole('menuitemcheckbox', { name: new RegExp(label) });

    it('holds ten emoji, three moods and two statuses, in that order, and nothing else', () => {
      expect(buttons(open())).toEqual([
        '👍',
        '👏',
        '❤️',
        '😂',
        '😮',
        '🎉',
        '🙏',
        '🤔',
        '👋',
        '🚀',
        'callReactEnergized',
        'callReactDiscouraged',
        'callReactTension',
        'callRaiseHand',
        'callReactAway',
      ]);
    });

    it('draws each mood and Attention with its own icon', () => {
      const panel = open();
      expect(
        [...panel.querySelectorAll('[data-call-state-icon]')].map((icon) =>
          icon.getAttribute('data-call-state-icon'),
        ),
      ).toEqual(['energized', 'discouraged', 'tension', 'attention', 'away']);
    });

    it('sends an emoji and closes', () => {
      const onSendReaction = vi.fn();
      const panel = open({ onSendReaction });
      fireEvent.click(
        [...panel.querySelectorAll('button')].find(
          (button) => button.textContent === '🙏',
        )!,
      );
      expect(onSendReaction).toHaveBeenCalledWith('🙏');
      expect(screen.queryByTestId('call-react-popover-content')).toBeNull();
    });

    it.each([
      ['callReactAway', false],
      ['callReactImBack', true],
    ] as const)('offers %s and toggles Away', (label, localAway) => {
      const onToggleAway = vi.fn();
      open({ onToggleAway, localAway });
      expect(awayItem(label).getAttribute('aria-checked')).toBe(
        String(localAway),
      );
      fireEvent.click(awayItem(label));
      expect(onToggleAway).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('call-react-popover-content')).toBeNull();
    });

    it.each(['energized', 'discouraged', 'tension'])(
      'sends the %s mood and closes',
      (mood) => {
        const onSendMood = vi.fn();
        const onSendReaction = vi.fn();
        open({ onSendMood, onSendReaction });
        fireEvent.click(moodItem(mood));
        expect(onSendMood).toHaveBeenCalledWith(mood);
        expect(onSendReaction).not.toHaveBeenCalled();
        expect(screen.queryByTestId('call-react-popover-content')).toBeNull();
      },
    );

    it('while the own mood runs, the mood buttons wait and the running one is pressed; emoji do not wait', () => {
      const panel = open({ localMood: 'discouraged' });
      for (const mood of ['energized', 'discouraged', 'tension']) {
        const button = moodItem(mood);
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-checked')).toBe(
          String(mood === 'discouraged'),
        );
      }
      expect(panel.querySelector('button')!.disabled).toBe(false);
    });

    it('offers Attention, and Withdraw while the own Attention is up', () => {
      open({ localHandRaised: true });
      const button = attentionItem('callLowerHand');
      expect(button.textContent).toBe('callLowerHand');
      expect(button.getAttribute('aria-checked')).toBe('true');
    });

    it('before the own call membership is known, only Attention can be clicked', () => {
      const panel = open({ canSendCallReactions: false });
      const enabled = [...panel.querySelectorAll('button')].filter(
        (button) => !button.disabled,
      );
      expect(enabled).toEqual([attentionItem('callRaiseHand')]);
    });
  });

  it('Reactions from More moves focus into the picker, and Escape returns it to More', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 36, availablePx: 230 }),
        })}
      />,
    );
    const more = screen.getByRole('button', { name: 'callControlsMore' });
    fireEvent.click(more);
    const item = screen.getByRole('menuitem', { name: 'callReactButton' });
    item.focus();
    fireEvent.click(item);
    const panel = screen.getByTestId('call-react-popover-content');
    expect(panel.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByTestId('call-react-popover-content')).toBeNull();
    expect(document.activeElement).toBe(more);
  });

  it('an open More that a resize removes is closed, and does not come back open', () => {
    const props = baseProps({
      floating: floating({ buttonPx: 36, availablePx: 230 }),
    });
    const view = render(<HumanChatPanelInCallControls {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    view.rerender(
      <HumanChatPanelInCallControls
        {...props}
        floating={floating({ availablePx: 1200 })}
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'callControlsMore' }),
    ).toBeNull();
    view.rerender(
      <HumanChatPanelInCallControls
        {...props}
        floating={floating({ buttonPx: 36, availablePx: 230 })}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'callControlsMore' }),
    ).toBeTruthy();
    expect(screen.queryAllByRole('menu')).toHaveLength(0);
  });

  it('a capture menu whose button moves into More is closed, and does not come back open', () => {
    const props = baseProps({ floating: floating({ availablePx: 1200 }) });
    const view = render(<HumanChatPanelInCallControls {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /^callCaptureLabel/ }));
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    /** A resize that keeps the button in the bar keeps the menu open. */
    view.rerender(
      <HumanChatPanelInCallControls
        {...props}
        floating={floating({ availablePx: 1100 })}
      />,
    );
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    /** Record moves into More: its menu closes... */
    view.rerender(
      <HumanChatPanelInCallControls
        {...props}
        floating={floating({ availablePx: 300, buttonPx: 32 })}
      />,
    );
    expect(
      barButtonLabels().some((l) => l.startsWith('callCaptureLabel')),
    ).toBe(false);
    /** ...and stays closed when the room comes back. */
    view.rerender(
      <HumanChatPanelInCallControls
        {...props}
        floating={floating({ availablePx: 1200 })}
      />,
    );
    expect(
      barButtonLabels().some((l) => l.startsWith('callCaptureLabel')),
    ).toBe(true);
    expect(screen.queryAllByRole('menu')).toHaveLength(0);
  });

  it('a wide PiP offers the record menu and the audio settings', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ floating: floating({ buttonPx: 32, pip: true }) })}
      />,
    );
    expect(barButtonLabels()).toContain('callSettingsLabel');
    expect(barButtonLabels()).not.toContain('callControlsMore');
    fireEvent.click(screen.getByRole('button', { name: /^callCaptureLabel/ }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('callCaptureModeTranscriptOnly');
    expect(menu.textContent).toContain(
      'callCaptureModeRecordingWithTranscript',
    );
  });

  it('a 144 px PiP wraps the bar onto two rows and keeps Leave', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 32, availablePx: 144, pip: true }),
        })}
      />,
    );
    expect(bar().hasAttribute('data-call-controls-wrap')).toBe(true);
    expect(bar().className).toContain('flex-wrap');
    expect((bar() as HTMLElement).style.maxWidth).toBe('144px');
    expect(barButtonLabels().at(-1)).toBe('callLeave');
    cleanup();
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ floating: floating({ availablePx: 1200 }) })}
      />,
    );
    expect(bar().hasAttribute('data-call-controls-wrap')).toBe(false);
    expect(bar().className).not.toContain('flex-wrap');
  });

  it('no filter on the bar or above a PiP menu (fixed menus anchor to the PiP window)', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          floating: floating({ buttonPx: 32, availablePx: 312, pip: true }),
        })}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    const menu = screen.getByRole('menu');
    for (let el = menu.parentElement; el; el = el.parentElement) {
      expect(el.className).not.toMatch(/backdrop-|(^|\s)blur-|filter/);
    }
    /** The glass is a layer inside the bar, behind the buttons. */
    const glass = bar().querySelector('[data-call-controls-glass]')!;
    expect(glass.className).toContain('backdrop-blur-md');
    expect(glass.contains(menu)).toBe(false);
  });

  it('closes its menus on a pointer down or Escape in the window it lives in (Document PiP)', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const pipDoc = frame.contentDocument!;
    const host = pipDoc.createElement('div');
    pipDoc.body.appendChild(host);
    try {
      render(
        <HumanChatPanelInCallControls
          {...baseProps({
            floating: floating({ buttonPx: 32, availablePx: 600, pip: true }),
          })}
        />,
        { container: host },
      );
      const settings = () =>
        host.querySelector<HTMLButtonElement>(
          'button[aria-label="callSettingsLabel"]',
        )!;
      fireEvent.click(settings());
      expect(host.querySelectorAll('[role="menu"]')).toHaveLength(1);
      fireEvent.pointerDown(pipDoc.body);
      expect(host.querySelectorAll('[role="menu"]')).toHaveLength(0);
      fireEvent.click(settings());
      expect(host.querySelectorAll('[role="menu"]')).toHaveLength(1);
      fireEvent.keyDown(pipDoc.body, { key: 'Escape' });
      expect(host.querySelectorAll('[role="menu"]')).toHaveLength(0);
    } finally {
      cleanup();
      frame.remove();
    }
  });
});

describe('call capture not offered', () => {
  const hasCaptureButton = () =>
    Array.from(document.querySelectorAll('button')).some((b) =>
      (b.getAttribute('aria-label') ?? '').startsWith('callCaptureLabel'),
    );

  it('is offered by default', () => {
    render(
      <HumanChatPanelInCallControls {...baseProps({ floating: floating() })} />,
    );
    expect(hasCaptureButton()).toBe(true);
  });

  it('leaves the record menu out of the bar and keeps settings', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ captureAvailable: false, floating: floating() })}
      />,
    );
    expect(hasCaptureButton()).toBe(false);
    expect(groupIds()).toEqual(['media', 'share', 'tools', 'leave']);
    expect(barButtonLabels()).toContain('callSettingsLabel');
    expect(barButtonLabels()).not.toContain('callControlsMore');
  });

  it('leaves the record item out of More in a narrow window', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({
          captureAvailable: false,
          floating: floating({ buttonPx: 32, availablePx: 240, pip: true }),
        })}
      />,
    );
    expect(hasCaptureButton()).toBe(false);
    /** Background still moves into More; record is not there. */
    fireEvent.click(screen.getByRole('button', { name: 'callControlsMore' }));
    const menu = screen.getByRole('menu');
    expect(menu.textContent).toContain('callBackgroundEffectLabel');
    expect(menu.textContent).not.toContain('callCaptureLabel');
  });

  it('leaves the record menu out of the panel banner', () => {
    render(
      <HumanChatPanelInCallControls
        {...baseProps({ captureAvailable: false, variant: 'inBanner' })}
      />,
    );
    expect(hasCaptureButton()).toBe(false);
    expect(screen.getByRole('button', { name: 'callLeave' })).toBeTruthy();
  });
});
