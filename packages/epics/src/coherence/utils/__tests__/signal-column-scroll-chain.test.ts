// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import {
  handleSignalColumnShellWheel,
  handleSignalColumnWheel,
} from '../signal-column-scroll-chain';

function wheelEvent(partial: {
  currentTarget: HTMLElement;
  target: Node;
  deltaX?: number;
  deltaY?: number;
  cancelable?: boolean;
  preventDefault: () => void;
}) {
  return {
    deltaX: 0,
    deltaY: 20,
    cancelable: true,
    ...partial,
  } as never;
}

describe('signal column wheel chain', () => {
  it('does not preventDefault on horizontal or non-cancelable wheel events', () => {
    const preventDefault = vi.fn();
    const shell = document.createElement('div');
    const header = document.createElement('div');
    shell.appendChild(header);

    handleSignalColumnShellWheel(
      wheelEvent({
        currentTarget: shell,
        target: header,
        deltaX: 40,
        deltaY: 2,
        preventDefault,
      }),
    );
    expect(preventDefault).not.toHaveBeenCalled();

    handleSignalColumnShellWheel(
      wheelEvent({
        currentTarget: shell,
        target: header,
        cancelable: false,
        preventDefault,
      }),
    );
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('does not preventDefault for a non-cancelable stack wheel', () => {
    const preventDefault = vi.fn();
    const stack = document.createElement('div');
    Object.defineProperty(stack, 'scrollHeight', { value: 40 });
    Object.defineProperty(stack, 'clientHeight', { value: 40 });
    handleSignalColumnWheel(
      wheelEvent({
        currentTarget: stack,
        target: stack,
        cancelable: false,
        preventDefault,
      }),
    );
    expect(preventDefault).not.toHaveBeenCalled();
  });
});
