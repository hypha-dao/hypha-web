// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeMentionsState } from '@hypha-platform/epics/home-mentions';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@hypha-platform/ui';

import { homeMention, translate } from './home-test-utils';

type BridgeProps = {
  unknownMemberLabel: string;
  directMessageLabel: string;
  onChange: (state: HomeMentionsState) => void;
};

const bridge = vi.hoisted(() => ({
  render: null as null | ((props: BridgeProps) => React.ReactNode),
  props: [] as BridgeProps[],
}));

vi.mock('next-intl', () => ({ useTranslations: () => translate }));
// The reader itself is tested in epics; here it is whatever the test makes it.
vi.mock('next/dynamic', () => ({
  default: () =>
    function Bridge(props: BridgeProps) {
      bridge.props.push(props);
      return bridge.render ? bridge.render(props) : null;
    },
}));

import {
  HOME_MENTIONS_LOADING,
  sameHomeMentions,
  useHomeMentions,
} from '../home-mentions-loader';

const open = () => true;
const ready = (mentions = [homeMention()]): HomeMentionsState => ({
  status: 'ready',
  mentions,
  open,
});

/**
 * A reader that reports on every render, each time a new object that says the
 * same. This is what the reader did on the preview of 29a5f0d5a.
 */
function ChattyBridge({ onChange }: BridgeProps) {
  React.useEffect(() => {
    onChange(ready([homeMention()]));
  });
  return null;
}

const renders = { count: 0, shown: [] as string[] };

/** Home's shape: the mentions state, the reader, and a space tile's tooltip. */
function Page({ enabled = true }: { enabled?: boolean }) {
  renders.count += 1;
  const { mentions, node } = useHomeMentions('en', enabled);
  renders.shown.push(`${mentions.status}:${mentions.mentions.length}`);
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button">space tile</button>
        </TooltipTrigger>
        <TooltipContent>Hypha Platform</TooltipContent>
      </Tooltip>
      <output data-testid="status">{mentions.status}</output>
      <output data-testid="count">{mentions.mentions.length}</output>
      {node}
    </TooltipProvider>
  );
}

describe('useHomeMentions', () => {
  beforeEach(() => {
    bridge.render = null;
    bridge.props = [];
    renders.count = 0;
    renders.shown = [];
  });
  afterEach(cleanup);

  // Regression for the crash of /home on the preview: "Maximum update depth
  // exceeded" (React error 185), thrown from the ref of a Radix trigger while
  // Home and the reader kept rendering each other.
  it('does not let a reader that reports on every render loop Home', () => {
    bridge.render = (props) => <ChattyBridge {...props} />;
    expect(() => render(<Page />)).not.toThrow();
    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(screen.getByRole('button', { name: 'space tile' })).toBeTruthy();
    // First paint, the report, and at most one render to see nothing changed.
    expect(renders.count).toBeLessThanOrEqual(4);
  });

  it('starts as loading and takes what the reader reports', () => {
    render(<Page />);
    expect(screen.getByTestId('status').textContent).toBe('loading');
    expect(bridge.props.at(-1)).toMatchObject({
      directMessageLabel: 'mentionDirectMessage',
      unknownMemberLabel: 'mentionUnknownSender',
    });
  });

  it('says mentions are unavailable when the reader throws, and keeps the page', () => {
    const quiet = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const warned = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    bridge.render = () => {
      throw new Error('chat chunk failed');
    };
    render(<Page />);
    expect(screen.getByTestId('status').textContent).toBe('unavailable');
    expect(screen.getByRole('button', { name: 'space tile' })).toBeTruthy();
    expect(warned).toHaveBeenCalled();
    quiet.mockRestore();
    warned.mockRestore();
  });

  it('does not mount the reader when it is not enabled', () => {
    render(<Page enabled={false} />);
    expect(bridge.props).toEqual([]);
    expect(screen.getByTestId('status').textContent).toBe('loading');
  });

  // Home turns the reader off when a sign-out starts, and on again for the
  // member who signs in next, and the page can stay mounted through both.
  it('keeps nothing of what was read once the reader is off', () => {
    // The member who leaves: a reader that reports one mention.
    bridge.render = (props) => <ChattyBridge {...props} />;
    const { rerender } = render(<Page />);
    expect(screen.getByTestId('status').textContent).toBe('ready');
    expect(screen.getByTestId('count').textContent).toBe('1');

    // Every render from here on, the first one included: the mention is not
    // shown for one more frame while the state is being reset.
    renders.shown = [];
    rerender(<Page enabled={false} />);
    expect(renders.shown.length).toBeGreaterThan(0);
    expect(new Set(renders.shown)).toEqual(new Set(['loading:0']));

    // The next member: a reader that has not reported yet.
    bridge.render = null;
    renders.shown = [];
    rerender(<Page enabled />);
    expect(renders.shown.length).toBeGreaterThan(0);
    expect(new Set(renders.shown)).toEqual(new Set(['loading:0']));
  });
});

describe('sameHomeMentions', () => {
  it('is true for two reports that say the same', () => {
    expect(sameHomeMentions(ready(), ready())).toBe(true);
    expect(
      sameHomeMentions(HOME_MENTIONS_LOADING, {
        ...HOME_MENTIONS_LOADING,
        mentions: [],
      }),
    ).toBe(true);
  });

  it.each<[string, HomeMentionsState]>([
    ['another status', { ...ready(), status: 'unavailable' }],
    ['another way to open', { ...ready(), open: () => false }],
    ['one more mention', ready([homeMention(), homeMention({ id: '$2' })])],
    ['no mention', ready([])],
    ['another text', ready([homeMention({ text: 'edited' })])],
    ['a sender now named', ready([homeMention({ senderName: 'Ada' })])],
    ['a space now known', ready([homeMention({ spaceTitle: 'Other' })])],
    ['another room title', ready([homeMention({ roomTitle: 'Other' })])],
  ])('is false for %s', (_case, next) => {
    expect(sameHomeMentions(ready(), next)).toBe(false);
  });
});
