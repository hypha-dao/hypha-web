import type * as React from 'react';
import {
  accentHoverFill,
  brandFontStack,
  contrastRatio,
  darkAccentText,
  type SpaceThemePaint,
} from '@hypha-platform/core/space/theme';

function selectionOn(
  colour: string | undefined,
  ground: string,
  fallback: string,
): string {
  if (colour && contrastRatio(colour, ground) >= 3) return colour;
  return fallback;
}

/** CSS variables for a saved Energy or brand theme. Hypha does not use these. */
export function spaceThemeScopeStyle(
  paint: SpaceThemePaint,
): React.CSSProperties {
  const paperDark = paint.paperDark ?? paint.ink;
  const inkDark = paint.inkDark ?? paint.paper;
  return {
    '--space-theme-accent': paint.accent,
    '--space-theme-deep': paint.accentDeep,
    '--space-theme-paper': paint.paper,
    '--space-theme-ink': paint.ink,
    '--space-theme-paper-dark': paperDark,
    '--space-theme-ink-dark': inkDark,
    '--space-theme-look': paint.template,
    '--space-theme-font':
      paint.template === 'energy'
        ? 'energy'
        : paint.fontHeading || paint.fontBody
        ? 'brand'
        : 'default',
    ...(paint.template === 'brand' && (paint.fontHeading || paint.fontBody)
      ? {
          '--space-theme-font-heading': brandFontStack(
            paint.fontHeading ?? paint.fontBody ?? 'Manrope',
          ),
          '--space-theme-font-body': brandFontStack(
            paint.fontBody ?? paint.fontHeading ?? 'Manrope',
          ),
          '--space-theme-font-heading-name':
            paint.fontHeading ?? paint.fontBody ?? 'Manrope',
          '--space-theme-font-body-name':
            paint.fontBody ?? paint.fontHeading ?? 'Manrope',
        }
      : {}),
    ...(paint.accentEnd ? { '--space-theme-accent-end': paint.accentEnd } : {}),
    ...(paint.selection || paint.selectionDark
      ? {
          '--space-theme-selection': selectionOn(
            paint.selection,
            paint.paper,
            paint.accentDeep,
          ),
          '--space-theme-selection-dark': selectionOn(
            paint.selectionDark ?? paint.selection,
            paperDark,
            paint.accent,
          ),
        }
      : {}),
    ...(paint.panel ? { '--space-theme-panel': paint.panel } : {}),
    ...(paint.panelDark ? { '--space-theme-panel-dark': paint.panelDark } : {}),
    ...(paint.line ? { '--space-theme-line': paint.line } : {}),
    ...(paint.lineDark ? { '--space-theme-line-dark': paint.lineDark } : {}),
    ...(paint.muted ? { '--space-theme-muted': paint.muted } : {}),
    ...(paint.mutedDark ? { '--space-theme-muted-dark': paint.mutedDark } : {}),
    ...(paint.input ? { '--space-theme-input': paint.input } : {}),
    ...(paint.inputDark ? { '--space-theme-input-dark': paint.inputDark } : {}),
    ...(paint.raised ? { '--space-theme-raised': paint.raised } : {}),
    ...(paint.raisedDark
      ? { '--space-theme-raised-dark': paint.raisedDark }
      : {}),
    ...(paint.toggle ? { '--space-theme-toggle': paint.toggle } : {}),
    ...(paint.toggleDark
      ? { '--space-theme-toggle-dark': paint.toggleDark }
      : {}),
    ...(paint.paperDark ? { '--space-theme-page': 'dark' } : {}),
    ...(paint.paperDark
      ? {
          '--space-theme-accent-text': darkAccentText(
            paint.accent,
            paint.paperDark,
            inkDark,
          ),
        }
      : {}),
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
    '--space-card-radius': paint.card === 'soft' ? '16px' : '0px',
    ...(paint.labelCase === 'sentence'
      ? { '--space-theme-label': 'sentence' }
      : {}),
  } as React.CSSProperties;
}

export function spaceThemeStyleValue(
  styles: React.CSSProperties,
  key: string,
): string | undefined {
  const value = (styles as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}
