import { describe, expect, it } from 'vitest';
import {
  ENERGY_SPACE_THEME,
  activeSpaceThemeChoice,
  contrastRatio,
  fitBrandTheme,
  isPublicHttpsUrl,
  isEnergySpacePaint,
  parseSpaceTheme,
  resolveSpaceThemePaint,
  brandGoogleFontsHref,
  optionalFontName,
  darkAccentText,
  gradientLabelReadable,
} from '../theme';

describe('resolveSpaceThemePaint', () => {
  it('paints Energy for an energy community with no saved theme', () => {
    const paint = resolveSpaceThemePaint(null, true);
    expect(paint).toEqual({
      accent: '#6ccb3f',
      accentDeep: '#3d7821',
      paper: '#f4f1e8',
      ink: '#0b1410',
      button: 'square',
      template: 'energy',
    });
    expect(isEnergySpacePaint(paint)).toBe(true);
  });

  it('keeps Hypha type for a brand theme, even with Energy colours', () => {
    expect(
      isEnergySpacePaint({
        accent: '#6ccb3f',
        accentDeep: '#3d7821',
        paper: '#f4f1e8',
        ink: '#0b1410',
        button: 'soft',
        template: 'brand',
      }),
    ).toBe(false);
    expect(isEnergySpacePaint(null)).toBe(false);
  });

  it('keeps image sampling when nothing is saved and energy is off', () => {
    expect(resolveSpaceThemePaint(null, false)).toBeNull();
    expect(
      resolveSpaceThemePaint({ template: 'hypha', button: 'square' }, true),
    ).toBeNull();
  });

  it('does not switch a saved Hypha energy community back to Energy', () => {
    expect(
      activeSpaceThemeChoice({ template: 'hypha', button: 'square' }, true),
    ).toBe('hypha');
  });

  it('uses a saved brand theme instead of the energy default', () => {
    const paint = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#367650',
        paper: '#fafbf5',
        ink: '#153b32',
        button: 'square',
      },
      true,
    );
    expect(paint?.accent).toBe('#f58b39');
    expect(paint?.button).toBe('square');
    expect(paint?.template).toBe('brand');
    expect(isEnergySpacePaint(paint)).toBe(false);
  });

  it('keeps a saved pill button on a brand theme', () => {
    const paint = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#c45e12',
        paper: '#fbfaf8',
        ink: '#1a1a1a',
        button: 'pill',
      },
      false,
    );
    expect(paint?.button).toBe('pill');
  });

  it('keeps saved brand fonts on the paint', () => {
    const paint = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#367650',
        paper: '#fafbf5',
        ink: '#153b32',
        button: 'pill',
        fontHeading: 'Manrope',
        fontBody: 'DM Sans',
      },
      false,
    );
    expect(paint?.fontHeading).toBe('Manrope');
    expect(paint?.fontBody).toBe('DM Sans');
  });

  it('keeps saved brand extras on the paint', () => {
    const paint = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#367650',
        paper: '#fafbf5',
        ink: '#153b32',
        button: 'pill',
        card: 'soft',
        labelCase: 'sentence',
        paperDark: '#0e221d',
        inkDark: '#fafbf5',
        accentEnd: '#f6971e',
        selection: '#7fbf94',
      },
      false,
    );
    expect(paint?.card).toBe('soft');
    expect(paint?.labelCase).toBe('sentence');
    expect(paint?.paperDark).toBe('#0e221d');
    expect(paint?.inkDark).toBe('#fafbf5');
    expect(paint?.accentEnd).toBe('#f6971e');
    expect(paint?.selection).toBe('#7fbf94');
  });

  it('keeps saved brand surfaces and drops them from an Energy paint', () => {
    const brand = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#f58b39',
        accentDeep: '#367650',
        paper: '#fafbf5',
        ink: '#153b32',
        button: 'pill',
        paperDark: '#0b1c18',
        inkDark: '#fafbf5',
        selection: '#367650',
        selectionDark: '#7fbf94',
        panel: '#ffffff',
        panelDark: '#122820',
        input: '#ffffff',
        toggle: '#dcefe3',
      },
      false,
    );
    expect(brand?.selection).toBe('#367650');
    expect(brand?.selectionDark).toBe('#7fbf94');
    expect(brand?.panel).toBe('#ffffff');
    expect(brand?.panelDark).toBe('#122820');
    expect(brand?.input).toBe('#ffffff');
    expect(brand?.toggle).toBe('#dcefe3');

    const energy = resolveSpaceThemePaint(
      {
        template: 'energy',
        accent: '#6ccb3f',
        accentDeep: '#3d7821',
        paper: '#f4f1e8',
        ink: '#0b1410',
        button: 'square',
        panel: '#ffffff',
        selectionDark: '#7fbf94',
      },
      true,
    );
    expect(energy?.template).toBe('energy');
    expect(energy?.panel).toBeUndefined();
    expect(energy?.selectionDark).toBeUndefined();
    expect(
      parseSpaceTheme({
        template: 'energy',
        button: 'square',
        panel: '#ffffff',
      })?.panel,
    ).toBeUndefined();
  });

  it('darkens a saved brand ink so call labels stay readable', () => {
    const paint = resolveSpaceThemePaint(
      {
        template: 'brand',
        accent: '#1144aa',
        accentDeep: '#0a2a66',
        paper: '#ffffff',
        ink: '#fafbf5',
        button: 'square',
      },
      false,
    );
    expect(paint?.ink).not.toBe('#fafbf5');
    expect(contrastRatio(paint!.ink, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(paint!.ink, paint!.paper)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('fitBrandTheme', () => {
  it('leaves the Energy green alone', () => {
    const fitted = fitBrandTheme(ENERGY_SPACE_THEME);
    expect(fitted.accent).toBe('#6ccb3f');
    expect(fitted.accentDeep).toBe('#3d7821');
    expect(fitted.note).toBeUndefined();
    expect(contrastRatio(fitted.accent!, fitted.ink!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(fitted.accentDeep!, fitted.paper!),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('adjusts a colour that fails on the page', () => {
    const fitted = fitBrandTheme({
      accent: '#ffff00',
      accentDeep: '#ffff66',
      paper: '#ffffff',
      ink: '#ffffff',
      button: 'soft',
    });
    expect(fitted.note).toBe('adjusted');
    expect(contrastRatio(fitted.ink!, fitted.paper!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(fitted.accent!, fitted.ink!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(fitted.button).toBe('soft');
    expect(
      contrastRatio(fitted.accentDeep!, fitted.paper!),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fitted.ink!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('stays square when the references do not show a corner', () => {
    expect(fitBrandTheme({ accent: '#1144aa' }).button).toBe('square');
  });

  it('falls back to square when the model button is not text', () => {
    expect(
      fitBrandTheme({
        accent: '#1144aa',
        button: 4 as unknown as string,
      }).button,
    ).toBe('square');
  });

  it('keeps a pill when the references show fully rounded ends', () => {
    expect(fitBrandTheme({ accent: '#1144aa', button: 'pill' }).button).toBe(
      'pill',
    );
    expect(fitBrandTheme({ accent: '#1144aa', button: 'Pill' }).button).toBe(
      'pill',
    );
  });

  it('keeps heading and body faces named by the references', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      paper: '#fafbf5',
      ink: '#153b32',
      fontHeading: 'Manrope',
      fontBody: 'DM Sans',
    });
    expect(fitted.fontHeading).toBe('Manrope');
    expect(fitted.fontBody).toBe('DM Sans');
    expect(fitted.ink).toBe('#153b32');
    expect(contrastRatio(fitted.ink!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('drops a font name that is not a plain typeface', () => {
    expect(
      optionalFontName('DM Sans; } body { background: red'),
    ).toBeUndefined();
    expect(
      fitBrandTheme({
        accent: '#1144aa',
        fontBody: 'DM Sans; } body { background: red',
      }).fontBody,
    ).toBeUndefined();
  });

  it('loads a Google face that the app does not already ship', () => {
    expect(brandGoogleFontsHref('Manrope', 'DM Sans')).toBe(
      'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap',
    );
    expect(brandGoogleFontsHref('Manrope', 'Sora')).toBeNull();
  });

  it('keeps LocalScale extras and a readable button label', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      accentDeep: '#367650',
      paper: '#fafbf5',
      ink: '#153b32',
      button: 'pill',
      fontHeading: 'Manrope',
      fontBody: 'DM Sans',
      card: '16px',
      labelCase: 'sentence case',
      paperDark: '#0E221D',
      inkDark: '#FAFBF5',
      accentEnd: '#F6971E',
      selection: '#7FBF94',
    });
    expect(fitted.card).toBe('soft');
    expect(fitted.labelCase).toBe('sentence');
    expect(fitted.paperDark).toBe('#0e221d');
    expect(fitted.inkDark).toBe('#fafbf5');
    expect(fitted.accentEnd).toBe('#f6971e');
    expect(fitted.selection).toBe('#7fbf94');
    expect(
      contrastRatio(fitted.selection!, fitted.paperDark!),
    ).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(fitted.accent!, fitted.ink!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(fitted.accentEnd!, fitted.ink!),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(fitted.inkDark!, fitted.paperDark!),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fitted.ink!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fitted.paperDark!, '#ffffff')).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      gradientLabelReadable(fitted.accent!, fitted.accentEnd!, fitted.ink!),
    ).toBe(true);
  });

  it('drops a gradient whose middle fails the button label', () => {
    const fitted = fitBrandTheme({
      accent: '#000000',
      accentDeep: '#000000',
      paper: '#ffffff',
      ink: '#767676',
      accentEnd: '#ffffff',
    });
    expect(fitted.accentEnd).toBeUndefined();
    expect(fitted.note).toBe('adjusted');
  });

  it('keeps a light selection when a dark selection is named', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      accentDeep: '#367650',
      paper: '#fafbf5',
      ink: '#153b32',
      paperDark: '#0b1c18',
      inkDark: '#fafbf5',
      selection: '#367650',
      selectionDark: '#7FBF94',
    });
    expect(fitted.selection).toBe('#367650');
    expect(fitted.selectionDark).toBe('#7fbf94');
    expect(
      contrastRatio(fitted.selection!, fitted.paper!),
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrastRatio(fitted.selectionDark!, fitted.paperDark!),
    ).toBeGreaterThanOrEqual(3);
  });

  it('keeps readable brand surfaces and drops one the page cannot read', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      accentDeep: '#367650',
      paper: '#fafbf5',
      ink: '#153b32',
      paperDark: '#0b1c18',
      inkDark: '#fafbf5',
      panel: '#FFFFFF',
      muted: '#fafbf5',
      input: '#ffffff',
      toggle: '#dcefe3',
    });
    expect(fitted.panel).toBe('#ffffff');
    expect(fitted.input).toBe('#ffffff');
    expect(fitted.toggle).toBe('#dcefe3');
    expect(fitted.muted).toBeUndefined();
    expect(fitted.note).toBe('adjusted');
  });

  it('fits a selection that disappears into the page', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      accentDeep: '#367650',
      paper: '#fafbf5',
      ink: '#153b32',
      paperDark: '#0e221d',
      inkDark: '#fafbf5',
      selection: '#0e221d',
    });
    expect(fitted.selection).toBeDefined();
    expect(fitted.selection).not.toBe('#0e221d');
    expect(
      contrastRatio(fitted.selection!, fitted.paperDark!),
    ).toBeGreaterThanOrEqual(3);
    expect(fitted.note).toBe('adjusted');
  });

  it('fits accent text against a custom dark page', () => {
    const text = darkAccentText('#6ccb3f', '#336633', '#ffffff');
    expect(contrastRatio(text, '#336633')).toBeGreaterThanOrEqual(4.5);
  });

  it('darkens a light brand ink so white call labels stay readable', () => {
    const fitted = fitBrandTheme({
      accent: '#1144aa',
      accentDeep: '#0a2a66',
      paper: '#ffffff',
      ink: '#fafbf5',
    });
    expect(fitted.note).toBe('adjusted');
    expect(fitted.ink).not.toBe('#fafbf5');
    expect(contrastRatio(fitted.ink!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fitted.ink!, fitted.paper!)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it('darkens a light dark-page colour so call labels stay readable', () => {
    const fitted = fitBrandTheme({
      accent: '#f58b39',
      accentDeep: '#367650',
      paper: '#fafbf5',
      ink: '#153b32',
      paperDark: '#e8efe8',
      inkDark: '#153b32',
    });
    expect(fitted.note).toBe('adjusted');
    expect(fitted.paperDark).not.toBe('#e8efe8');
    expect(contrastRatio(fitted.paperDark!, '#ffffff')).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(fitted.inkDark!, fitted.paperDark!),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every pair readable when an Energy fallback would break the page', () => {
    const fitted = fitBrandTheme({
      accentDeep: '#666666',
      paper: '#777777',
      ink: '#000000',
    });
    expect(fitted.note).toBe('adjusted');
    expect(contrastRatio(fitted.ink!, fitted.paper!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(contrastRatio(fitted.accent!, fitted.ink!)).toBeGreaterThanOrEqual(
      4.5,
    );
    expect(
      contrastRatio(fitted.accentDeep!, fitted.paper!),
    ).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(fitted.ink!, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('isPublicHttpsUrl', () => {
  it('allows a public https link', () => {
    expect(isPublicHttpsUrl('https://hypha-energy-hub.lovable.app/')).toBe(
      true,
    );
    expect(isPublicHttpsUrl('https://[2001:4860:4860::8888]/')).toBe(true);
    expect(isPublicHttpsUrl('https://[::ffff:8.8.8.8]/')).toBe(true);
  });

  it('refuses private and non-https targets', () => {
    expect(isPublicHttpsUrl('http://example.com')).toBe(false);
    expect(isPublicHttpsUrl('https://localhost/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://127.0.0.1/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://10.0.0.8/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://192.168.0.2/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://169.254.169.254/latest')).toBe(false);
    expect(isPublicHttpsUrl('https://space.local/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://[::1]/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://[fc00::1]/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://[fe80::1]/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://[::ffff:127.0.0.1]/brand')).toBe(false);
    expect(isPublicHttpsUrl('https://[::ffff:7f00:1]/brand')).toBe(false);
  });
});
