import { describe, expect, it, vi } from 'vitest';
import {
  getMilestoneStatusDragId,
  getTaskStatusDragSlug,
  setMilestoneStatusDragData,
  setTaskStatusDragData,
} from '../quest-status-dnd';

function dragEvent() {
  const store = new Map<string, string>();
  return {
    dataTransfer: {
      setData: (type: string, value: string) => {
        store.set(type, value);
      },
      getData: (type: string) => store.get(type) ?? '',
      effectAllowed: 'none' as string,
      dropEffect: 'none' as string,
    },
  } as unknown as React.DragEvent<HTMLElement>;
}

describe('quest status drag payload', () => {
  it('round-trips a task slug the way the quest board does', () => {
    const event = dragEvent();
    setTaskStatusDragData(event, 'dig');
    expect(getTaskStatusDragSlug(event)).toBe('dig');
    expect(getMilestoneStatusDragId(event)).toBeNull();
  });

  it('round-trips a milestone id without colliding with task slugs', () => {
    const event = dragEvent();
    setMilestoneStatusDragData(event, 42);
    expect(getMilestoneStatusDragId(event)).toBe(42);
    expect(getTaskStatusDragSlug(event)).toBeNull();
  });

  it('falls back to the in-memory slug when the transfer is empty', () => {
    const event = dragEvent();
    vi.spyOn(event.dataTransfer, 'getData').mockReturnValue('');
    expect(getTaskStatusDragSlug(event, 'pump')).toBe('pump');
    expect(getMilestoneStatusDragId(event, 9)).toBe(9);
  });
});
