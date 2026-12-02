import { describe, expect, it, vi } from 'vitest';
import {
  announceCallMenuOpen,
  onOtherCallMenuOpen,
} from '../call-menu-exclusive';

describe('call menu exclusivity', () => {
  it('an opening menu closes the menus of every other owner, not its own', () => {
    const closeLayout = vi.fn();
    const closeControls = vi.fn();
    const offLayout = onOtherCallMenuOpen('layout', closeLayout);
    const offControls = onOtherCallMenuOpen('controls', closeControls);
    announceCallMenuOpen('controls');
    expect(closeLayout).toHaveBeenCalledTimes(1);
    expect(closeControls).not.toHaveBeenCalled();
    announceCallMenuOpen('layout');
    expect(closeControls).toHaveBeenCalledTimes(1);
    offLayout();
    offControls();
    announceCallMenuOpen('quality');
    expect(closeLayout).toHaveBeenCalledTimes(1);
    expect(closeControls).toHaveBeenCalledTimes(1);
  });

  it('does not depend on a document: a menu open while the dock moves to the PiP still hears the others', () => {
    const close = vi.fn();
    const off = onOtherCallMenuOpen('layout', close);
    /** The announcing menu now lives in another window; no document is involved. */
    announceCallMenuOpen('placement');
    expect(close).toHaveBeenCalledTimes(1);
    off();
  });
});
