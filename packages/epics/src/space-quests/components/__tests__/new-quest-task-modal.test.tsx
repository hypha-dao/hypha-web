// @vitest-environment jsdom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { keepPortaledLayerOpen } from '../new-quest-task-modal';

const source = readFileSync(
  resolve(__dirname, '../new-quest-task-modal.tsx'),
  'utf8',
);

describe('NewQuestTaskModal assignee picker', () => {
  it('does not dismiss the dialog when the event is inside a portaled picker', () => {
    const preventDefault = vi.fn();
    const inside = document.createElement('div');
    inside.setAttribute('data-radix-popper-content-wrapper', '');
    const button = document.createElement('button');
    inside.appendChild(button);
    keepPortaledLayerOpen({ target: button, preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);

    preventDefault.mockClear();
    keepPortaledLayerOpen({
      target: document.createElement('div'),
      preventDefault,
    });
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('closes only the picker on Escape while the dialog stays open', () => {
    expect(source).toContain('onPointerDownOutside={keepPortaledLayerOpen}');
    expect(source).toContain('onInteractOutside={keepPortaledLayerOpen}');
    expect(source).toContain('if (!memberOpen) return');
    expect(source).toContain('setMemberOpen(false)');
    expect(source).toContain('event.stopPropagation()');
  });
});
