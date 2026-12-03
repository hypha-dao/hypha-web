// @vitest-environment jsdom
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CallConnectionQualityState,
  CallOwnStatus,
} from '@hypha-platform/core/client';
import {
  CallConnectionQualityProvider,
  useLocalCallConnectionStatus,
} from '../call-connection-quality-context';
import {
  CALL_OWN_STATUS_LABEL_MS,
  CallOwnStatusIndicator,
  ownStatusLabelKey,
  useCallOwnStatusChange,
} from '../call-own-status-indicator';
import { CALL_CHROME_AUTO_HIDE_MS } from '../call-surface-chrome';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

const GOOD: CallOwnStatus = { level: 'good', reasons: [] };
const CHECKING: CallOwnStatus = { level: 'unknown', reasons: [] };
const WEAK: CallOwnStatus = { level: 'weak', reasons: ['scorePoor'] };
const LOST: CallOwnStatus = { level: 'lost', reasons: ['offline'] };
const RECONNECTING: CallOwnStatus = {
  level: 'reconnecting',
  reasons: ['reconnecting', 'scoreLost'],
};

function value(localStatus: CallOwnStatus | null): CallConnectionQualityState {
  return { local: 'ok', remoteBySid: new Map(), localStatus };
}

/** As the overlay: the change is decided above the indicator, which can remount (page <-> PiP). */
function Harness({
  show = true,
  ...props
}: Partial<Parameters<typeof CallOwnStatusIndicator>[0]> & { show?: boolean }) {
  const change = useCallOwnStatusChange(
    useLocalCallConnectionStatus()?.level ?? null,
  );
  return show ? <CallOwnStatusIndicator {...props} change={change} /> : null;
}

function renderWith(
  status: CallOwnStatus | null,
  props: Partial<Parameters<typeof Harness>[0]> = {},
) {
  let current = status;
  let currentProps = props;
  const tree = (): ReactNode => (
    <CallConnectionQualityProvider value={value(current)}>
      <Harness {...currentProps} />
    </CallConnectionQualityProvider>
  );
  const view = render(tree());
  return {
    ...view,
    setStatus: (next: CallOwnStatus | null) => {
      current = next;
      view.rerender(tree());
    },
    setProps: (next: Partial<Parameters<typeof Harness>[0]>) => {
      currentProps = { ...currentProps, ...next };
      view.rerender(tree());
    },
  };
}

/** jsdom has no PointerEvent, so the pointer type is set on the event by hand. */
function pointerEnter(target: Element, pointerType: 'mouse' | 'touch') {
  const event = createEvent.pointerOver(target);
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(target, event);
}

const button = () => document.querySelector('button')!;
const root = () => document.querySelector('[data-call-own-status]');
const card = () => document.querySelector('[data-call-own-status-card]');
const label = () => document.querySelector('[data-call-own-status-label]');
const polite = () =>
  document.querySelector('[role="status"]')?.textContent ?? '';
const assertive = () =>
  document.querySelector('[role="alert"]')?.textContent ?? '';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CallOwnStatusIndicator (#2863): what it shows', () => {
  it('renders nothing outside a call', () => {
    renderWith(null);
    expect(root()).toBeNull();
  });

  it.each([
    [GOOD, 'good', 'callOwnStatusGood'],
    [WEAK, 'weak', 'callOwnStatusWeak'],
    [LOST, 'lost', 'callOwnStatusLost'],
    [RECONNECTING, 'reconnecting', 'callOwnStatusReconnecting'],
    [CHECKING, 'unknown', 'callOwnStatusChecking'],
  ] as const)(
    'shows %j with a label for screen readers',
    (status, level, title) => {
      renderWith(status);
      expect(root()?.getAttribute('data-call-own-status')).toBe(level);
      expect(button().getAttribute('aria-label')).toBe(title);
    },
  );

  it('pulses a ring around the weak icon, with no dot on top of it (#2862)', () => {
    renderWith(WEAK);
    expect(
      document.querySelector('[data-call-own-status-pulse]'),
    ).not.toBeNull();
    const glyph = document.querySelector('[data-call-own-status-glyph]')!;
    expect(glyph.childElementCount).toBe(1);
    expect(glyph.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('pulses only for a weak connection', () => {
    renderWith(GOOD);
    expect(document.querySelector('[data-call-own-status-pulse]')).toBeNull();
  });

  it('is a real button that does not look like one (no fill, no border)', () => {
    renderWith(GOOD);
    expect(button().tagName).toBe('BUTTON');
    expect(button().getAttribute('type')).toBe('button');
    expect(button().className).toContain('bg-transparent');
    expect(button().className).toContain('border-transparent');
  });

  it('describes the state and every active reason for a screen reader', () => {
    renderWith(RECONNECTING);
    const describedBy = button().getAttribute('aria-describedby')!;
    const text = document.getElementById(describedBy)?.textContent ?? '';
    expect(text).toContain('callOwnStatusReconnecting');
    expect(text).toContain('callOwnStatusReasonReconnecting');
    expect(text).toContain('callOwnStatusReasonScoreLost');
  });

  it('uses a different shape per state, not only a colour', () => {
    const shapes = new Set<string>();
    for (const status of [GOOD, WEAK, LOST, RECONNECTING, CHECKING]) {
      const { container, unmount } = renderWith(status);
      const svg = container.querySelector('button svg');
      shapes.add(
        svg?.getAttribute('class')?.match(/lucide-[a-z-]+/)?.[0] ?? '',
      );
      unmount();
    }
    expect(shapes.size).toBe(5);
  });

  it('draws the divider only when window buttons follow it', () => {
    const { unmount } = renderWith(GOOD, { withDivider: true });
    expect(root()?.className).toContain('border-e');
    unmount();
    renderWith(GOOD, { withDivider: false });
    expect(root()?.className).not.toContain('border-e');
  });
});

describe('CallOwnStatusIndicator: the reasons card', () => {
  it('opens on click and lists the reasons as bullets, then closes on a second click', () => {
    renderWith(RECONNECTING);
    expect(card()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    const items = Array.from(card()!.querySelectorAll('li')).map(
      (li) => li.textContent,
    );
    expect(items).toEqual([
      'callOwnStatusReasonReconnecting',
      'callOwnStatusReasonScoreLost',
    ]);
    fireEvent.click(button());
    expect(card()).toBeNull();
  });

  it('says how it is when good or checking, without a problem list', () => {
    renderWith(GOOD);
    fireEvent.click(button());
    expect(card()?.textContent).toContain('callOwnStatusReasonGood');
  });

  it('opens on mouse hover and closes when the pointer leaves', () => {
    renderWith(WEAK);
    pointerEnter(root()!, 'mouse');
    expect(card()).not.toBeNull();
    fireEvent.pointerOut(root()!, { relatedTarget: document.body });
    expect(card()).toBeNull();
  });

  it('does not open on a touch hover (a tap opens it)', () => {
    renderWith(WEAK, { variant: 'touch' });
    pointerEnter(root()!, 'touch');
    expect(card()).toBeNull();
    fireEvent.click(button());
    expect(card()).not.toBeNull();
  });

  it('a click on a card opened by hover closes it (the click always toggles what is shown)', () => {
    renderWith(WEAK);
    pointerEnter(root()!, 'mouse');
    expect(card()).not.toBeNull();
    fireEvent.click(button());
    expect(card()).toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('closes on Escape and on a press outside', () => {
    renderWith(WEAK);
    fireEvent.click(button());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(card()).toBeNull();
    fireEvent.click(button());
    fireEvent.pointerDown(document.body);
    expect(card()).toBeNull();
  });

  it('closes on Escape in the new document after moving into another window (Document PiP)', () => {
    const { setProps } = renderWith(WEAK);
    fireEvent.click(button());
    expect(card()).not.toBeNull();
    const pipDoc = document.implementation.createHTMLDocument('pip');
    const host = document.querySelector('[data-call-own-status]')!
      .parentElement!;
    pipDoc.body.appendChild(pipDoc.adoptNode(host));
    /** A re-render, as the dock does when the window changes. */
    setProps({ variant: 'pip' });
    act(() => {
      pipDoc.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    });
    expect(pipDoc.querySelector('[data-call-own-status-card]')).toBeNull();
  });

  it('stays open on a press inside the card', () => {
    renderWith(WEAK);
    fireEvent.click(button());
    fireEvent.pointerDown(card()!);
    expect(card()).not.toBeNull();
  });
});

describe('CallOwnStatusIndicator: a change of status', () => {
  it('shows and announces nothing on the first render or when the first score arrives', () => {
    const { setStatus } = renderWith(CHECKING);
    expect(label()).toBeNull();
    setStatus(GOOD);
    act(() => vi.advanceTimersByTime(100));
    expect(label()).toBeNull();
    expect(polite()).toBe('');
    expect(assertive()).toBe('');
  });

  it('slides a short label out for a weak status, folds it back, and announces politely', () => {
    const { setStatus } = renderWith(GOOD);
    setStatus(WEAK);
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelWeak',
    );
    /** Rendered closed first, then opened on the next frame so the transition runs. */
    expect(label()?.className).toContain('max-w-0');
    act(() => vi.advanceTimersByTime(30));
    expect(label()?.className).toContain('opacity-100');
    expect(polite()).toBe('callOwnStatusWeak');
    expect(assertive()).toBe('');
    act(() => vi.advanceTimersByTime(CALL_OWN_STATUS_LABEL_MS.hold + 200));
    expect(label()?.className).toContain('max-w-0');
    act(() => vi.advanceTimersByTime(300));
    expect(label()).toBeNull();
  });

  it('keeps the whole life of the label under the 3 s auto-hide of the chrome', () => {
    const { in: fadeIn, hold, out } = CALL_OWN_STATUS_LABEL_MS;
    expect(fadeIn + hold + out + 20).toBeLessThan(CALL_CHROME_AUTO_HIDE_MS);
  });

  it('announces a lost connection assertively, not politely', () => {
    const { setStatus } = renderWith(GOOD);
    setStatus(LOST);
    expect(assertive()).toBe('callOwnStatusLost');
    expect(polite()).toBe('');
  });

  it('confirms a recovery with Reconnected, and a weak recovery with Connection good', () => {
    const a = renderWith(RECONNECTING);
    a.setStatus(GOOD);
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelReconnected',
    );
    expect(polite()).toBe('callOwnStatusLabelReconnected');
    a.unmount();
    const b = renderWith(WEAK);
    b.setStatus(GOOD);
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelGood',
    );
  });

  it('confirms the recovery after going offline, with a checking phase in between', () => {
    const { setStatus } = renderWith(GOOD);
    setStatus(LOST);
    setStatus(CHECKING);
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelLost',
    );
    setStatus(GOOD);
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelReconnected',
    );
    expect(polite()).toBe('callOwnStatusLabelReconnected');
  });

  it('a remounted indicator (page <-> PiP) shows the rest of the label and does not announce again', () => {
    const { setStatus, setProps } = renderWith(GOOD);
    setStatus(LOST);
    expect(assertive()).toBe('callOwnStatusLost');
    act(() => vi.advanceTimersByTime(500));
    setProps({ show: false });
    setProps({ show: true });
    expect(label()?.getAttribute('data-call-own-status-label')).toBe(
      'callOwnStatusLabelLost',
    );
    expect(assertive()).toBe('');
    act(() => vi.advanceTimersByTime(2_500));
    expect(label()).toBeNull();
  });

  it('never labels or announces "checking"', () => {
    const { setStatus } = renderWith(GOOD);
    setStatus(CHECKING);
    expect(label()).toBeNull();
    expect(polite()).toBe('');
    expect(assertive()).toBe('');
  });

  it('clears its timers when it unmounts', () => {
    const { setStatus, unmount } = renderWith(GOOD);
    setStatus(WEAK);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('ownStatusLabelKey', () => {
  it('maps a change to its label, or to none', () => {
    expect(ownStatusLabelKey('good', 'weak')).toBe('callOwnStatusLabelWeak');
    expect(ownStatusLabelKey('weak', 'lost')).toBe('callOwnStatusLabelLost');
    expect(ownStatusLabelKey('good', 'reconnecting')).toBe(
      'callOwnStatusLabelReconnecting',
    );
    expect(ownStatusLabelKey('lost', 'good')).toBe(
      'callOwnStatusLabelReconnected',
    );
    expect(ownStatusLabelKey('unknown', 'good')).toBeNull();
    /** Back online: checking sits between the problem and good. */
    expect(ownStatusLabelKey('unknown', 'good', 'lost')).toBe(
      'callOwnStatusLabelReconnected',
    );
    expect(ownStatusLabelKey('unknown', 'good', 'weak')).toBe(
      'callOwnStatusLabelGood',
    );
    expect(ownStatusLabelKey('good', 'unknown')).toBeNull();
    expect(ownStatusLabelKey('good', 'good')).toBeNull();
  });
});
