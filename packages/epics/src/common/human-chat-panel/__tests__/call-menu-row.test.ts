import { describe, expect, it } from 'vitest';
import { callMenuRowClass, callMenuRowStateClass } from '../call-menu-row';

describe('call menu row look', () => {
  it('fills the whole selected row, in dark and light menus', () => {
    expect(callMenuRowStateClass({ selected: true, dark: true })).toContain(
      'bg-white/15',
    );
    expect(callMenuRowStateClass({ selected: true, dark: false })).toContain(
      'bg-muted',
    );
  });

  it('only hovers an unselected row', () => {
    const dark = callMenuRowStateClass({ selected: false, dark: true });
    expect(dark).toContain('hover:bg-white/10');
    expect(dark).not.toMatch(/(^| )bg-white/);
    const light = callMenuRowStateClass({ selected: false, dark: false });
    expect(light).toContain('hover:bg-muted/80');
    expect(light).not.toMatch(/(^| )bg-muted( |$)/);
  });

  it('keeps the geometry with the caller', () => {
    const row = callMenuRowClass({ dark: true, className: 'py-1' });
    expect(row).toContain('rounded-lg');
    expect(row).toContain('py-1');
  });

  it('shows keyboard focus on every row, selected or not, dark or light', () => {
    for (const dark of [true, false]) {
      for (const selected of [true, false]) {
        expect(callMenuRowStateClass({ selected, dark })).toMatch(
          /focus-visible:ring-/,
        );
      }
    }
  });
});
