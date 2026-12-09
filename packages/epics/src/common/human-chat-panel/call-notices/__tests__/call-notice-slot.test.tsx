// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CALL_NOTICE_MIN_STAY_MS,
  CALL_NOTICE_TRANSIENT_MS,
  type CallNotice,
} from '../call-notice-queue';
import { CallNoticeSlot } from '../call-notice-slot';
import { CallRecordingChip } from '../call-recording-chip';
import { useCallNoticeQueue } from '../use-call-notice-queue';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: Record<string, unknown>) =>
    values ? `${key}:${JSON.stringify(values)}` : key,
}));

function Harness({ notices }: { notices: CallNotice[] }) {
  const view = useCallNoticeQueue(notices);
  return (
    <div data-holds={view.holdsControls ? 'yes' : 'no'}>
      <button type="button" data-outside="">
        Outside
      </button>
      <textarea data-composer="" />
      <CallNoticeSlot view={view} />
    </div>
  );
}

function renderSlot(initial: CallNotice[]) {
  const view = render(<Harness notices={initial} />);
  return {
    ...view,
    set: (next: CallNotice[]) => {
      act(() => {
        view.rerender(<Harness notices={next} />);
      });
    },
  };
}

const card = () => document.querySelector('[data-call-notice]');
const statusRegion = () =>
  document.querySelector('[data-call-notice-announce="status"]')!;
const alertRegion = () =>
  document.querySelector('[data-call-notice-announce="alert"]')!;
const dismissButton = () =>
  document.querySelector<HTMLButtonElement>('[data-call-notice-dismiss]')!;
const actionButton = () =>
  document.querySelector<HTMLButtonElement>('[data-call-notice-action]');
const nextButton = () =>
  document.querySelector<HTMLButtonElement>('[data-call-notice-next]');
const holds = () =>
  document.querySelector('[data-holds]')?.getAttribute('data-holds');

const camInfo: CallNotice = {
  id: 'camera',
  severity: 'info',
  title: 'Camera disconnected. Now using Desk camera.',
};
const micWarning: CallNotice = {
  id: 'microphone',
  severity: 'warning',
  title: 'Microphone disconnected',
  detail: 'You are muted.',
};
function callError(onAction: () => void, busy = false): CallNotice {
  return {
    id: 'call-error',
    severity: 'error',
    title: "Couldn't connect",
    detail: 'Check your network, then try again.',
    action: { label: 'Try again', onAction, busy },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CallNoticeSlot (#2862): what it shows and announces', () => {
  it('renders nothing visible without notices, but keeps both live regions', () => {
    renderSlot([]);
    expect(card()).toBeNull();
    expect(statusRegion().getAttribute('role')).toBe('status');
    expect(statusRegion().getAttribute('aria-live')).toBe('polite');
    expect(alertRegion().getAttribute('role')).toBe('alert');
    expect(statusRegion().textContent).toBe('');
    expect(alertRegion().textContent).toBe('');
  });

  it('announces a warning assertively, with its title and detail', () => {
    renderSlot([micWarning]);
    expect(card()?.getAttribute('data-call-notice')).toBe('warning');
    expect(card()?.textContent).toContain('Microphone disconnected');
    expect(card()?.textContent).toContain('You are muted.');
    expect(alertRegion().textContent).toBe(
      'Microphone disconnected. You are muted.',
    );
    expect(statusRegion().textContent).toBe('');
  });

  it('announces information politely and fades it after 5 s', () => {
    renderSlot([camInfo]);
    expect(statusRegion().textContent).toBe(camInfo.title);
    expect(alertRegion().textContent).toBe('');
    act(() => {
      vi.advanceTimersByTime(CALL_NOTICE_TRANSIENT_MS - 1);
    });
    expect(card()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(card()).toBeNull();
  });

  it('labels the card with its title, as a group', () => {
    renderSlot([micWarning]);
    const id = card()!.getAttribute('aria-labelledby')!;
    expect(card()!.getAttribute('role')).toBe('group');
    expect(document.getElementById(id)?.textContent).toBe(
      'Microphone disconnected',
    );
  });

  it('announces a second notice with the same wording as a new node', () => {
    renderSlot([micWarning, { ...micWarning, id: 'microphone-2' }]);
    const first = alertRegion().firstElementChild;
    expect(first?.textContent).toBe('Microphone disconnected. You are muted.');
    fireEvent.click(dismissButton());
    expect(card()?.getAttribute('data-call-notice-id')).toBe('microphone-2');
    const second = alertRegion().firstElementChild;
    expect(second?.textContent).toBe(first?.textContent);
    expect(second).not.toBe(first);
  });

  it('announces the same notice again when it comes back after the slot was empty', () => {
    const view = renderSlot([micWarning]);
    const first = alertRegion().firstElementChild;
    view.set([]);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(card()).toBeNull();
    expect(alertRegion().textContent).toBe('');
    view.set([{ ...micWarning }]);
    expect(alertRegion().textContent).toBe(
      'Microphone disconnected. You are muted.',
    );
    expect(alertRegion().firstElementChild).not.toBe(first);
  });

  it('does not announce again when the source re-renders the same notice', () => {
    const view = renderSlot([{ ...micWarning }]);
    const before = alertRegion();
    view.set([{ ...micWarning }]);
    view.set([{ ...micWarning }]);
    expect(alertRegion()).toBe(before);
    expect(alertRegion().textContent).toBe(
      'Microphone disconnected. You are muted.',
    );
  });
});

describe('CallNoticeSlot: closing, the queue and the keyboard (D1a, D7, D17)', () => {
  it('has an X on every notice that closes it and shows the next', () => {
    renderSlot([micWarning, camInfo]);
    expect(dismissButton().getAttribute('aria-label')).toBe(
      'callNoticeDismiss',
    );
    fireEvent.click(dismissButton());
    expect(card()?.getAttribute('data-call-notice-id')).toBe('camera');
    fireEvent.click(dismissButton());
    expect(card()).toBeNull();
  });

  it('shows "+N waiting" and skips to the next on a click', () => {
    renderSlot([micWarning, { ...micWarning, id: 'share', title: 'Share' }]);
    expect(nextButton()?.textContent).toBe('callNoticeWaiting:{"count":1}');
    expect(nextButton()?.getAttribute('aria-label')).toBe(
      'callNoticeShowNext:{"count":1}',
    );
    fireEvent.click(nextButton()!);
    expect(card()?.getAttribute('data-call-notice-id')).toBe('share');
    expect(nextButton()).toBeNull();
  });

  it('closes the notice with Esc while it has the focus', () => {
    renderSlot([micWarning]);
    dismissButton().focus();
    fireEvent.keyDown(dismissButton(), { key: 'Escape' });
    expect(card()).toBeNull();
  });

  it('withdraws a notice its source no longer passes', () => {
    const view = renderSlot([micWarning]);
    view.set([]);
    act(() => {
      vi.advanceTimersByTime(CALL_NOTICE_MIN_STAY_MS);
    });
    expect(card()).toBeNull();
  });
});

describe('CallNoticeSlot: action errors (D10, D12, D17)', () => {
  it('holds the controls and moves the focus to the action', () => {
    const onAction = vi.fn();
    renderSlot([callError(onAction)]);
    expect(holds()).toBe('yes');
    expect(document.activeElement).toBe(actionButton());
    expect(actionButton()?.textContent).toBe('Try again');
  });

  it('does not hold the controls or take the focus for a warning', () => {
    const outside = () =>
      document.querySelector<HTMLButtonElement>('[data-outside]')!;
    const view = renderSlot([]);
    outside().focus();
    view.set([micWarning]);
    expect(holds()).toBe('no');
    expect(document.activeElement).toBe(outside());
  });

  it('does not take the focus from someone typing', () => {
    const view = renderSlot([]);
    const composer =
      document.querySelector<HTMLTextAreaElement>('[data-composer]')!;
    composer.focus();
    view.set([callError(vi.fn())]);
    expect(holds()).toBe('yes');
    expect(document.activeElement).toBe(composer);
  });

  it('gives the focus back when the notice is closed', () => {
    const outside = () =>
      document.querySelector<HTMLButtonElement>('[data-outside]')!;
    const view = renderSlot([]);
    outside().focus();
    view.set([callError(vi.fn())]);
    expect(document.activeElement).toBe(actionButton());
    fireEvent.keyDown(actionButton()!, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(holds()).toBe('no');
    expect(document.activeElement).toBe(outside());
  });

  it('keeps the return target when one action error hands over to the next', () => {
    const outside = () =>
      document.querySelector<HTMLButtonElement>('[data-outside]')!;
    const view = renderSlot([]);
    outside().focus();
    view.set([
      callError(vi.fn()),
      { ...callError(vi.fn()), id: 'session', title: 'Session expired' },
    ]);
    expect(document.activeElement).toBe(actionButton());
    fireEvent.click(nextButton()!);
    expect(card()?.getAttribute('data-call-notice-id')).toBe('session');
    expect(document.activeElement).toBe(actionButton());
    fireEvent.keyDown(actionButton()!, { key: 'Escape' });
    fireEvent.keyDown(actionButton()!, { key: 'Escape' });
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(outside());
  });

  it('gives the focus back, and forgets the target, when the error is withdrawn', () => {
    const outside = () =>
      document.querySelector<HTMLButtonElement>('[data-outside]')!;
    const view = renderSlot([]);
    outside().focus();
    view.set([callError(vi.fn())]);
    expect(document.activeElement).toBe(actionButton());
    view.set([]);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(outside());
    // A later, unrelated card does not send the focus back to that old control.
    view.set([micWarning]);
    dismissButton().focus();
    fireEvent.click(dismissButton());
    expect(document.activeElement).not.toBe(outside());
  });

  it('takes the focus once a busy action stops being busy', () => {
    const onAction = vi.fn();
    const view = renderSlot([callError(onAction, true)]);
    expect(document.activeElement).not.toBe(actionButton());
    view.set([callError(onAction, false)]);
    expect(document.activeElement).toBe(actionButton());
  });

  it('calls the latest callback of the source', () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = renderSlot([callError(first)]);
    view.set([callError(second)]);
    fireEvent.click(actionButton()!);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('shows a busy action as disabled, and does not call it again', () => {
    const onAction = vi.fn();
    renderSlot([callError(onAction, true)]);
    expect(actionButton()?.disabled).toBe(true);
    expect(actionButton()?.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(actionButton()!);
    expect(onAction).not.toHaveBeenCalled();
  });
});

/** Every animation class must be gated on `motion-safe:`, so reduced motion shows no movement. */
function ungatedAnimationClasses(root: ParentNode): string[] {
  const found: string[] = [];
  root.querySelectorAll('[class]').forEach((element) => {
    const classes = (element.getAttribute('class') ?? '').split(/\s+/);
    for (const name of classes) {
      if (/^(animate-|slide-in|fade-in|duration-)/.test(name)) found.push(name);
    }
  });
  return found;
}

describe('reduced motion (D9, D17)', () => {
  it('gates every animation of the slot and the card on motion-safe', () => {
    renderSlot([{ ...callError(vi.fn()), busy: true }]);
    expect(card()).not.toBeNull();
    expect(ungatedAnimationClasses(document.body)).toEqual([]);
  });

  it('gates the recording pulse on motion-safe, keeping a static ring', () => {
    render(<CallRecordingChip />);
    const pulse = document.querySelector('[data-call-recording-pulse]')!;
    expect(pulse).not.toBeNull();
    expect(ungatedAnimationClasses(document.body)).toEqual([]);
  });
});

describe('CallRecordingChip (D6, D18)', () => {
  it('is icon only, named "Recording"', () => {
    render(<CallRecordingChip />);
    const chip = document.querySelector('[data-call-recording-chip]')!;
    expect(chip.getAttribute('role')).toBe('img');
    expect(chip.getAttribute('aria-label')).toBe('callRecordingChip');
    expect(chip.getAttribute('data-call-recording-chip')).toBe('recording');
    expect(chip.textContent).toBe('');
  });

  it('shows a pause icon without the pulse when paused', () => {
    render(<CallRecordingChip paused />);
    const chip = document.querySelector('[data-call-recording-chip]')!;
    expect(chip.getAttribute('aria-label')).toBe('callRecordingChipPaused');
    expect(
      document.querySelector('[data-call-recording-dot="paused"]'),
    ).not.toBeNull();
    expect(document.querySelector('[data-call-recording-pulse]')).toBeNull();
  });

  it('shows the remaining time beside the dot when given', () => {
    render(<CallRecordingChip timeLeft="Ends in 12 min" />);
    const chip = document.querySelector('[data-call-recording-chip]')!;
    expect(chip.textContent).toBe('Ends in 12 min');
    expect(chip.getAttribute('aria-label')).toBe(
      'callRecordingChip. Ends in 12 min',
    );
  });
});

describe('CallRecordingChip as a button', () => {
  it('names itself and shows the card again on click, with a big enough target', () => {
    const onShowDetails = vi.fn();
    render(<CallRecordingChip density="phone" onShowDetails={onShowDetails} />);
    const button = screen.getByRole('button', {
      name: 'callRecordingChip. callRecordingChipShowDetails',
    });
    expect(button.style.minHeight).toBe('44px');
    expect(
      document
        .querySelector('[data-call-recording-chip]')
        ?.getAttribute('role'),
    ).toBeNull();
    fireEvent.click(button);
    expect(onShowDetails).toHaveBeenCalledTimes(1);
  });
});

describe('messages (8 locales)', () => {
  const locales = ['en', 'de', 'es', 'fr', 'mk', 'nl', 'no', 'pt'];
  const keys = [
    'callNoticeDismiss',
    'callNoticeWaiting',
    'callNoticeShowNext',
    'callRecordingChip',
    'callRecordingChipPaused',
  ];

  it.each(locales)(
    '%s has every notice key, with {count} where needed',
    (locale) => {
      const messages = JSON.parse(
        readFileSync(
          resolve(
            __dirname,
            `../../../../../../i18n/src/messages/${locale}.json`,
          ),
          'utf8',
        ),
      ) as { HumanChatPanel: Record<string, string> };
      for (const key of keys) {
        expect(messages.HumanChatPanel[key]?.trim()).toBeTruthy();
      }
      expect(messages.HumanChatPanel.callNoticeWaiting).toContain('{count}');
      expect(messages.HumanChatPanel.callNoticeShowNext).toContain('{count}');
    },
  );
});
