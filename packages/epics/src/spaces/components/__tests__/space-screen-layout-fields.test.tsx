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
});
