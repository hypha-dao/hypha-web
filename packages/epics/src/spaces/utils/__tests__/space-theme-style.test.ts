import { describe, expect, it } from 'vitest';
import { spaceThemeScopeStyle } from '../space-theme-style';

const LOCALSCALE = {
  template: 'brand' as const,
  accent: '#f58b39',
  accentDeep: '#367650',
  paper: '#fafbf5',
  ink: '#153b32',
  button: 'pill' as const,
  paperDark: '#0e221d',
  inkDark: '#fafbf5',
  selection: '#7fbf94',
};

describe('space theme scope style', () => {
  it('keeps a dark-only selection off the light page', () => {
    const style = spaceThemeScopeStyle(LOCALSCALE) as Record<string, string>;
    expect(style['--space-theme-paper']).toBe('#fafbf5');
    expect(style['--space-theme-ink']).toBe('#153b32');
    expect(style['--space-theme-paper-dark']).toBe('#0e221d');
    expect(style['--space-theme-selection']).toBe('#367650');
    expect(style['--space-theme-selection-dark']).toBe('#7fbf94');
    expect(style['--space-theme-look']).toBe('brand');
  });

  it('emits named brand surfaces', () => {
    const style = spaceThemeScopeStyle({
      ...LOCALSCALE,
      panel: '#ffffff',
      panelDark: '#122820',
      input: '#ffffff',
      toggle: '#dcefe3',
      selectionDark: '#9ad4ad',
    }) as Record<string, string>;
    expect(style['--space-theme-panel']).toBe('#ffffff');
    expect(style['--space-theme-panel-dark']).toBe('#122820');
    expect(style['--space-theme-input']).toBe('#ffffff');
    expect(style['--space-theme-toggle']).toBe('#dcefe3');
    expect(style['--space-theme-selection-dark']).toBe('#9ad4ad');
  });

  it('marks an Energy paint so brand button rules stay off', () => {
    const style = spaceThemeScopeStyle({
      template: 'energy',
      accent: '#6ccb3f',
      accentDeep: '#3d7821',
      paper: '#f4f1e8',
      ink: '#0b1410',
      button: 'square',
    }) as Record<string, string>;
    expect(style['--space-theme-look']).toBe('energy');
    expect(style['--space-theme-panel']).toBeUndefined();
    expect(style['--space-theme-toggle']).toBeUndefined();
  });
});
