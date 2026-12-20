'use client';

import {
  brandGoogleFontsHref,
  type SpaceThemePaint,
} from '@hypha-platform/core/space/theme';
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
  const fontKind = spaceThemeStyleValue(paintStyle, '--space-theme-font');
  const energyType = fontKind === 'energy';
  const brandType = fontKind === 'brand';
  const look = spaceThemeStyleValue(paintStyle, '--space-theme-look');
  const cardSoft =
    spaceThemeStyleValue(paintStyle, '--space-card-radius') === '16px';
  const gradient = Boolean(
    spaceThemeStyleValue(paintStyle, '--space-theme-accent-end'),
  );
  const sentence =
    spaceThemeStyleValue(paintStyle, '--space-theme-label') === 'sentence';
  const darkPage =
    spaceThemeStyleValue(paintStyle, '--space-theme-page') === 'dark';
  const selection = Boolean(
    spaceThemeStyleValue(paintStyle, '--space-theme-selection'),
  );
  const raised = Boolean(
    spaceThemeStyleValue(paintStyle, '--space-theme-raised') ||
      spaceThemeStyleValue(paintStyle, '--space-theme-raised-dark'),
  );

  return (
    <div
      className={cn(className)}
      data-space-accent-scope=""
      data-space-theme="fixed"
      data-space-look={look === 'brand' || look === 'energy' ? look : undefined}
      data-space-button={button}
      data-space-card={cardSoft ? 'soft' : undefined}
      data-space-label={sentence ? 'sentence' : undefined}
      data-space-fill={gradient ? 'gradient' : undefined}
      data-space-page={darkPage ? 'dark' : undefined}
      data-space-selection={selection ? '' : undefined}
      data-space-raised={raised ? '' : undefined}
      data-space-font={energyType ? 'energy' : brandType ? 'brand' : undefined}
      style={paintStyle}
    >
      <SpaceThemeBrandFonts paintStyle={paintStyle} />
      {children}
    </div>
  );
}

const THEME_DOCUMENT_VALUE =
  /^(#[0-9a-fA-F]{6}|0px|8px|16px|999px|energy|brand|default|sentence|dark)$/;
const THEME_FONT_NAME = /^[A-Za-z][A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;
const THEME_FONT_STACK =
  /^(?:var\(--font-(?:body|heading|code-face|hanken|space-mono)\)|"[A-Za-z][A-Za-z0-9]+(?: [A-Za-z0-9]+)*"), ui-sans-serif, system-ui, sans-serif$/;
const BRAND_FONT_LINK_ID = 'hypha-space-brand-fonts';

function SpaceThemeBrandFonts({
  paintStyle,
}: {
  paintStyle: React.CSSProperties;
}) {
  const heading = spaceThemeStyleValue(
    paintStyle,
    '--space-theme-font-heading-name',
  );
  const body = spaceThemeStyleValue(paintStyle, '--space-theme-font-body-name');

  React.useEffect(() => {
    const href = brandGoogleFontsHref(heading, body);
    const existing = document.getElementById(
      BRAND_FONT_LINK_ID,
    ) as HTMLLinkElement | null;
    if (!href) {
      existing?.remove();
      return;
    }
    const link = existing ?? document.createElement('link');
    link.id = BRAND_FONT_LINK_ID;
    link.rel = 'stylesheet';
    if (link.href !== href) link.href = href;
    if (!existing) document.head.appendChild(link);
    return () => {
      document.getElementById(BRAND_FONT_LINK_ID)?.remove();
    };
  }, [heading, body]);

  return null;
}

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
      if (
        key === '--space-theme-font-heading' ||
        key === '--space-theme-font-body'
      ) {
        return THEME_FONT_STACK.test(value) ? [`${key}:${value}`] : [];
      }
      if (
        key === '--space-theme-font-heading-name' ||
        key === '--space-theme-font-body-name'
      ) {
        return THEME_FONT_NAME.test(value) ? [`${key}:${value}`] : [];
      }
      if (!THEME_DOCUMENT_VALUE.test(value)) return [];
      return [`${key}:${value}`];
    })
    .join(';');
  const fontHref = brandGoogleFontsHref(paint.fontHeading, paint.fontBody);
  if (!declarations && !fontHref) return null;
  return (
    <>
      {declarations ? <style>{`:root{${declarations}}`}</style> : null}
      {fontHref ? <link rel="stylesheet" href={fontHref} /> : null}
    </>
  );
}
