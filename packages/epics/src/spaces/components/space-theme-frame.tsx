'use client';

import { type SpaceThemePaint } from '@hypha-platform/core/space/theme';
import { cn } from '@hypha-platform/ui-utils';
import * as React from 'react';
import {
  spaceThemeScopeStyle,
  spaceThemeStyleValue,
} from '../utils/space-theme-style';
import { useSpaceAccentPortalStyles } from './space-accent-portal-context';
import { useSpaceThemePreview } from './space-theme-preview';

/**
 * Paints a fixed theme across the space, including the settings panel.
 * Hypha leaves this wrapper unmarked so the page stays as it is today.
 * `initialPaint` is the server's answer, so the first paint does not flash
 * the default page before the images are sampled.
 */
export function SpaceThemeFrame({
  className,
  children,
  spaceSlug,
  initialPaint = null,
}: {
  className?: string;
  children: React.ReactNode;
  spaceSlug?: string;
  initialPaint?: SpaceThemePaint | null;
}) {
  const styles = useSpaceAccentPortalStyles();
  const previewApi = useSpaceThemePreview();
  const preview =
    spaceSlug && previewApi?.preview?.slug === spaceSlug
      ? previewApi.preview
      : null;
  const portalPaper = spaceThemeStyleValue(styles, '--space-theme-paper');
  // The server paint covers the first render. After that, the hero's styles
  // are the source of truth, including a return to Hypha (no paper).
  const [clientReady, setClientReady] = React.useState(false);
  React.useEffect(() => {
    setClientReady(true);
  }, []);

  const paintStyle = preview
    ? preview.paint
      ? spaceThemeScopeStyle(preview.paint)
      : null
    : portalPaper
    ? styles
    : clientReady
    ? null
    : initialPaint
    ? spaceThemeScopeStyle(initialPaint)
    : null;

  if (!paintStyle) {
    return <div className={className}>{children}</div>;
  }

  const buttonRadius = spaceThemeStyleValue(
    paintStyle,
    '--space-button-radius',
  );
  const button =
    buttonRadius === '999px'
      ? 'pill'
      : buttonRadius === '8px'
      ? 'soft'
      : 'square';
  const energyType =
    spaceThemeStyleValue(paintStyle, '--space-theme-font') === 'energy';

  return (
    <div
      className={cn(className)}
      data-space-accent-scope=""
      data-space-theme="fixed"
      data-space-button={button}
      data-space-font={energyType ? 'energy' : undefined}
      style={paintStyle}
    >
      {children}
    </div>
  );
}

const THEME_DOCUMENT_VALUE = /^(#[0-9a-fA-F]{6}|0px|8px|999px|energy|default)$/;

/**
 * Puts the saved colours on the document so the space menu and the phone bar
 * can use them on the first paint. The frame itself only covers the column.
 */
export function SpaceThemeDocumentStyle({
  paint,
}: {
  paint: SpaceThemePaint | null;
}) {
  if (!paint) return null;
  const declarations = Object.entries(spaceThemeScopeStyle(paint))
    .flatMap(([key, value]) => {
      if (!key.startsWith('--') || typeof value !== 'string') return [];
      if (!THEME_DOCUMENT_VALUE.test(value)) return [];
      return [`${key}:${value}`];
    })
    .join(';');
  if (!declarations) return null;
  return <style>{`:root{${declarations}}`}</style>;
}
