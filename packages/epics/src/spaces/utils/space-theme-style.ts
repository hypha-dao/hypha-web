import type * as React from 'react';
import {
  accentHoverFill,
  type SpaceThemePaint,
} from '@hypha-platform/core/space/theme';

/** CSS variables for a saved Energy or brand theme. Hypha does not use these. */
export function spaceThemeScopeStyle(
  paint: SpaceThemePaint,
): React.CSSProperties {
  return {
    '--space-theme-accent': paint.accent,
    '--space-theme-deep': paint.accentDeep,
    '--space-theme-paper': paint.paper,
    '--space-theme-ink': paint.ink,
    '--space-theme-font': paint.template === 'energy' ? 'energy' : 'default',
    '--space-accent-solid': paint.accent,
    '--space-accent-solid-hover': accentHoverFill(paint.accent, paint.ink),
    '--space-accent-contrast': paint.ink,
    '--space-accent-luminous': paint.accent,
    '--space-button-radius':
      paint.button === 'pill'
        ? '999px'
        : paint.button === 'soft'
        ? '8px'
        : '0px',
  } as React.CSSProperties;
}

export function spaceThemeStyleValue(
  styles: React.CSSProperties,
  key: string,
): string | undefined {
  const value = (styles as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}
