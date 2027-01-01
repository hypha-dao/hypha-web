// @vitest-environment jsdom
import * as React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultHomeLayout,
  type HomeLayout,
  type HomeWidgetKey,
} from '@hypha-platform/core/home-layout';

import { MockLink, translate } from './home-test-utils';

vi.mock('next-intl', () => ({ useTranslations: () => translate }));
vi.mock('next/link', () => ({ default: MockLink }));
vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));
vi.mock(
  '@hypha-platform/epics',
  async () => (await import('./home-test-utils')).homeEpicsStubs,
);
vi.mock(
  '@hypha-platform/ui',
  async () => (await import('./home-test-utils')).homeUiStubs,
);

import { HomeCustomizeSheet } from '../home-customize-sheet';

function Harness({
  layout = defaultHomeLayout(),
  onSave,
  onOpenChange = () => undefined,
  open = true,
}: {
  layout?: HomeLayout;
  onSave: (layout: HomeLayout | null) => Promise<void>;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
}) {
  return (
    <HomeCustomizeSheet
      open={open}
      onOpenChange={onOpenChange}
      layout={layout}
      onSave={onSave}
    />
  );
}

const row = (key: HomeWidgetKey) =>
  screen.getByTestId(`home-customize-row-${key}`);
const slotOf = (key: HomeWidgetKey) =>
  screen.getByTestId(`home-customize-slot-${key}`).textContent;
const order = () =>
  screen
    .getAllByTestId(/^home-customize-row-/)
    .map((item) =>
      item.getAttribute('data-testid')!.replace('home-customize-row-', ''),
    );
const save = () => screen.getByTestId('home-customize-save');
const reset = () => screen.getByTestId('home-customize-reset');
const button = (key: HomeWidgetKey, name: RegExp | string) =>
  within(row(key)).getByRole('button', { name });

describe('HomeCustomizeSheet', () => {
  afterEach(cleanup);

  it('lists the eight widgets in order with where each one sits', () => {
    render(<Harness onSave={async () => undefined} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe(
      'customizeTitle',
    );
    expect(order()).toEqual([
      'spaces-for-you',
      'waiting-on-you',
      'my-adventures',
      'my-drafts',
      'relevant-signals',
      'my-wallet',
      'calls',
      'across-the-platform',
    ]);
    expect(slotOf('waiting-on-you')).toBe('slotMain');
    // My drafts: right after My adventures, in the main column, with its text.
    expect(slotOf('my-drafts')).toBe('slotMain');
    expect(row('my-drafts').textContent).toContain('widgetDrafts');
    expect(row('my-drafts').textContent).toContain('widgetDraftsDescription');
    // Featured spaces: a widget like the others, first in the main column.
    expect(slotOf('spaces-for-you')).toBe('slotMain');
    expect(row('spaces-for-you').textContent).toContain('widgetSpaces');
    expect(row('spaces-for-you').textContent).toContain(
      'widgetSpacesDescription',
    );
    expect(slotOf('my-wallet')).toBe('slotRail');
    expect(row('my-wallet').textContent).toContain('widgetWallet');
    expect(row('my-wallet').textContent).toContain('widgetWalletDescription');
    expect(slotOf('calls')).toBe('slotRail');
    // Across the platform: listed, with its text, and off until turned on.
    expect(slotOf('across-the-platform')).toBe('slotHidden');
    expect(row('across-the-platform').getAttribute('data-shown')).toBe('false');
    expect(row('across-the-platform').textContent).toContain('widgetPlatform');
    expect(row('across-the-platform').textContent).toContain(
      'widgetPlatformDescription',
    );
    expect(
      within(row('across-the-platform'))
        .getByRole('switch')
        .getAttribute('aria-checked'),
    ).toBe('false');
    expect(row('waiting-on-you').textContent).toContain(
      'widgetWaitingDescription',
    );
    // Nothing to save or reset on the untouched default.
    expect(save().hasAttribute('disabled')).toBe(true);
    expect(reset().hasAttribute('disabled')).toBe(true);
  });

  it('holds every change as a draft and saves it only on SAVE LAYOUT', async () => {
    const onSave = vi.fn(async () => undefined);
    const onOpenChange = vi.fn();
    render(<Harness onSave={onSave} onOpenChange={onOpenChange} />);

    // Hide Relevant signals.
    fireEvent.click(within(row('relevant-signals')).getByRole('switch'));
    expect(slotOf('relevant-signals')).toBe('slotHidden');
    // Move Calls into the main column.
    fireEvent.click(button('calls', 'railOn:{"widget":"widgetCalls"}'));
    expect(slotOf('calls')).toBe('slotMain');
    // Move Waiting on you into the rail.
    fireEvent.click(
      button('waiting-on-you', 'railOff:{"widget":"waitingOnYou"}'),
    );
    expect(slotOf('waiting-on-you')).toBe('slotRail');
    // Turn Across the platform on: it comes back in the rail.
    fireEvent.click(within(row('across-the-platform')).getByRole('switch'));
    expect(slotOf('across-the-platform')).toBe('slotRail');
    // And hide it on mobile only.
    fireEvent.click(button('across-the-platform', 'screenMobileShown'));
    // My adventures up one.
    fireEvent.click(
      button('my-adventures', 'screenMoveUp:{"screen":"widgetAdventures"}'),
    );
    expect(order().slice(0, 3)).toEqual([
      'spaces-for-you',
      'my-adventures',
      'waiting-on-you',
    ]);

    expect(onSave).not.toHaveBeenCalled();
    expect(save().hasAttribute('disabled')).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      order: [
        'spaces-for-you',
        'my-adventures',
        'waiting-on-you',
        'my-drafts',
        'relevant-signals',
        'my-wallet',
        'calls',
        'across-the-platform',
      ],
      hidden: ['relevant-signals'],
      rail: ['my-wallet', 'across-the-platform', 'waiting-on-you'],
      hiddenMobile: ['across-the-platform'],
    });
  });

  it('greys a hidden widget and locks its move, rail and mobile controls', () => {
    render(
      <Harness
        layout={{ ...defaultHomeLayout(), hidden: ['across-the-platform'] }}
        onSave={async () => undefined}
      />,
    );
    const hidden = row('across-the-platform');
    expect(hidden.getAttribute('data-shown')).toBe('false');
    expect(slotOf('across-the-platform')).toBe('slotHidden');
    const controls = within(hidden).getAllByRole('button');
    for (const control of controls) {
      expect(control.hasAttribute('disabled')).toBe(true);
    }
    expect(
      within(hidden).getByRole('switch').getAttribute('aria-checked'),
    ).toBe('false');
    // The last visible widget cannot move further down.
    expect(button('calls', /screenMoveDown/).hasAttribute('disabled')).toBe(
      true,
    );
    expect(
      button('spaces-for-you', /screenMoveUp/).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('saves Across the platform turned on as the layout of the person', async () => {
    const onSave = vi.fn(async () => undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.click(within(row('across-the-platform')).getByRole('switch'));
    expect(row('across-the-platform').getAttribute('data-shown')).toBe('true');
    // No longer the default, so it can be saved and reset.
    expect(reset().hasAttribute('disabled')).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      ...defaultHomeLayout(),
      hidden: [],
    });
  });

  it('resets the draft to the defaults and saves that as no layout', async () => {
    const onSave = vi.fn(async () => undefined);
    render(
      <Harness
        layout={{
          order: [
            'calls',
            'waiting-on-you',
            'my-adventures',
            'relevant-signals',
            'across-the-platform',
          ],
          hidden: ['my-adventures'],
          rail: [],
          hiddenMobile: ['calls'],
        }}
        onSave={onSave}
      />,
    );
    expect(order()[0]).toBe('calls');
    // Across the platform was on in the layout the person had.
    expect(slotOf('across-the-platform')).toBe('slotMain');
    fireEvent.click(reset());
    expect(order().slice(0, 2)).toEqual(['spaces-for-you', 'waiting-on-you']);
    expect(slotOf('across-the-platform')).toBe('slotHidden');
    expect(slotOf('my-adventures')).toBe('slotMain');
    expect(slotOf('calls')).toBe('slotRail');
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(null));
  });

  it('drops an unsaved draft when it is closed and opened again', () => {
    const view = render(<Harness onSave={async () => undefined} />);
    fireEvent.click(within(row('calls')).getByRole('switch'));
    expect(slotOf('calls')).toBe('slotHidden');
    view.rerender(<Harness open={false} onSave={async () => undefined} />);
    expect(screen.queryByTestId('home-customize-row-calls')).toBeNull();
    view.rerender(<Harness onSave={async () => undefined} />);
    expect(slotOf('calls')).toBe('slotRail');
  });

  it('stays open with a message when the save fails, and can be retried', async () => {
    const onOpenChange = vi.fn();
    const onSave = vi
      .fn<[HomeLayout | null], Promise<void>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    render(<Harness onSave={onSave} onOpenChange={onOpenChange} />);
    fireEvent.click(within(row('calls')).getByRole('switch'));
    await act(async () => {
      fireEvent.click(save());
    });
    expect(screen.getByTestId('home-customize-error').textContent).toBe(
      'customizeSaveFailed',
    );
    expect(onOpenChange).not.toHaveBeenCalled();
    // The draft is still there to send again.
    expect(slotOf('calls')).toBe('slotHidden');
    await act(async () => {
      fireEvent.click(save());
    });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByTestId('home-customize-error')).toBeNull();
  });

  it('explains how the layout is saved and shown', () => {
    render(<Harness onSave={async () => undefined} />);
    for (const key of [
      'customizeHowTitle',
      'customizeHowSaved',
      'customizeHowRail',
      'customizeHowMobile',
    ]) {
      expect(screen.getByText(key)).toBeTruthy();
    }
  });
});
