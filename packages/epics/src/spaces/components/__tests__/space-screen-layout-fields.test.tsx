// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { TooltipProvider } from '@hypha-platform/ui';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string) => key,
}));

import { SPACE_OVERVIEW_SECTION_KEYS } from '@hypha-platform/core/space/screen-layout';
import { SpaceScreenLayoutFields } from '../space-screen-layout-fields';

function setup() {
  const handlers = {
    onLayoutChange: vi.fn(),
    onPipelineEnabledChange: vi.fn(),
    onTaskBoardEnabledChange: vi.fn(),
  };
  render(
    <TooltipProvider>
      <SpaceScreenLayoutFields
        pipelineEnabled
        taskBoardEnabled={false}
        energyEnabled={false}
        memoryEnabled={false}
        {...handlers}
      />
    </TooltipProvider>,
  );
  const rowOf = (description: string) =>
    screen.getByText(description).closest('li') as HTMLElement;
  return { ...handlers, rowOf };
}

afterEach(cleanup);

describe('SpaceScreenLayoutFields', () => {
  it('lists the task board right after pipeline, each on its own switch', () => {
    const { rowOf } = setup();
    const pipeline = rowOf('pipelineEnabledDescription');
    const taskBoard = rowOf('taskBoardEnabledDescription');

    expect(pipeline.nextElementSibling).toBe(taskBoard);
    expect(
      within(pipeline).getByRole('switch').getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(taskBoard).getByRole('switch').getAttribute('aria-checked'),
    ).toBe('false');
  });

  it('turns the task board on without touching pipeline or the hidden list', () => {
    const { rowOf, ...handlers } = setup();
    fireEvent.click(
      within(rowOf('taskBoardEnabledDescription')).getByRole('switch'),
    );

    expect(handlers.onTaskBoardEnabledChange).toHaveBeenCalledWith(true);
    expect(handlers.onPipelineEnabledChange).not.toHaveBeenCalled();
    expect(handlers.onLayoutChange).not.toHaveBeenCalled();
  });

  it('turns Core contributors on after stats when the saved order never listed it', () => {
    const handlers = {
      onLayoutChange: vi.fn(),
      onPipelineEnabledChange: vi.fn(),
      onTaskBoardEnabledChange: vi.fn(),
    };
    render(
      <TooltipProvider>
        <SpaceScreenLayoutFields
          pipelineEnabled
          taskBoardEnabled={false}
          energyEnabled={false}
          memoryEnabled={false}
          overviewOrder={['people', 'mission', 'stats', 'quests', 'ask']}
          overviewHidden={['core-contributors']}
          {...handlers}
        />
      </TooltipProvider>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'overviewSectionsExpand' }),
    );
    const row = screen
      .getByDisplayValue('overviewSectionCoreContributors')
      .closest('li') as HTMLElement;
    expect(within(row).getByRole('switch').getAttribute('aria-checked')).toBe(
      'false',
    );
    fireEvent.click(within(row).getByRole('switch'));
    expect(handlers.onLayoutChange).toHaveBeenCalled();
    const layout = handlers.onLayoutChange.mock.calls.at(-1)?.[0] as {
      overview: { order: string[]; hidden: string[] };
    };
    expect(layout.overview.order).toEqual([
      'people',
      'mission',
      'stats',
      'core-contributors',
      'quests',
      'ask',
    ]);
    expect(layout.overview.hidden).not.toContain('core-contributors');
  });

  it('moves a catalog-tail auto-append after stats when turning Core contributors on', () => {
    const handlers = {
      onLayoutChange: vi.fn(),
      onPipelineEnabledChange: vi.fn(),
      onTaskBoardEnabledChange: vi.fn(),
    };
    render(
      <TooltipProvider>
        <SpaceScreenLayoutFields
          pipelineEnabled
          taskBoardEnabled={false}
          energyEnabled={false}
          memoryEnabled={false}
          overviewOrder={[...SPACE_OVERVIEW_SECTION_KEYS]}
          overviewHidden={['core-contributors']}
          {...handlers}
        />
      </TooltipProvider>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'overviewSectionsExpand' }),
    );
    const row = screen
      .getByDisplayValue('overviewSectionCoreContributors')
      .closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('switch'));
    const layout = handlers.onLayoutChange.mock.calls.at(-1)?.[0] as {
      overview: { order: string[]; hidden: string[] };
    };
    expect(
      layout.overview.order[layout.overview.order.indexOf('stats') + 1],
    ).toBe('core-contributors');
    expect(layout.overview.order.at(-1)).not.toBe('core-contributors');
    expect(layout.overview.hidden).not.toContain('core-contributors');
  });

  it('keeps an explicit Core contributors reorder when turning the widget on', () => {
    const handlers = {
      onLayoutChange: vi.fn(),
      onPipelineEnabledChange: vi.fn(),
      onTaskBoardEnabledChange: vi.fn(),
    };
    const explicitOrder = [
      'core-contributors',
      'people',
      'mission',
      'stats',
      'ask',
    ];
    render(
      <TooltipProvider>
        <SpaceScreenLayoutFields
          pipelineEnabled
          taskBoardEnabled={false}
          energyEnabled={false}
          memoryEnabled={false}
          overviewOrder={explicitOrder}
          overviewHidden={['core-contributors']}
          {...handlers}
        />
      </TooltipProvider>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'overviewSectionsExpand' }),
    );
    const row = screen
      .getByDisplayValue('overviewSectionCoreContributors')
      .closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('switch'));
    const layout = handlers.onLayoutChange.mock.calls.at(-1)?.[0] as {
      overview: { order: string[]; hidden: string[] };
    };
    expect(layout.overview.order).toEqual(explicitOrder);
    expect(layout.overview.hidden).not.toContain('core-contributors');
  });
});
