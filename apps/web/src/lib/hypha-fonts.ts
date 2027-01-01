import localFont from 'next/font/local';

/**
 * Hypha type system (self-hosted → CSS variables on <html>):
 * - Body / UI: Manrope → `--font-body`
 * - Titles: Sora → `--font-heading`
 * - Code / addresses: IBM Plex Mono → `--font-code-face`
 *   (distinct from Tailwind `--font-mono` stack token)
 * - Energy spaces: Hanken Grotesk → `--font-hanken`,
 *   Space Mono → `--font-space-mono`
 *
 * Latin files live in `./fonts` (SIL OFL). Preview builds were failing in
 * `next/font/google` when Google Fonts returned extensionless `/l/font?kit=`
 * URLs (`Cannot read properties of null (reading '1')` in loader.js).
 * Same pairing as https://io.hypha.earth/website.
 *
 * `unicode-range` is inlined: next/font only accepts literal loader options.
 *
 * Only Manrope and Sora are preloaded: every first screen is set in them.
 * The other nine files (code face, the two Energy families) are still
 * declared, so the browser fetches one when text on the page uses it. As
 * preloads they were fetched on every first visit, ahead of the scripts.
 */

export const manrope = localFont({
  src: './fonts/manrope-latin.woff2',
  display: 'swap',
  weight: '300 700',
  variable: '--font-body',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

export const sora = localFont({
  src: './fonts/sora-latin.woff2',
  display: 'swap',
  weight: '300 700',
  variable: '--font-heading',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

export const ibmPlexMono = localFont({
  src: [
    {
      path: './fonts/ibm-plex-mono-latin-400.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: './fonts/ibm-plex-mono-latin-500.woff2',
      weight: '500',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  variable: '--font-code-face',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Hypha Energy text. Loaded with the app so an Energy space can switch to it. */
export const hankenGrotesk = localFont({
  src: [
    {
      path: './fonts/hanken-grotesk-latin-300.woff2',
      weight: '300',
      style: 'normal',
    },
    {
      path: './fonts/hanken-grotesk-latin-400.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: './fonts/hanken-grotesk-latin-500.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: './fonts/hanken-grotesk-latin-600.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: './fonts/hanken-grotesk-latin-700.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  variable: '--font-hanken',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Hypha Energy small labels. */
export const spaceMono = localFont({
  src: [
    {
      path: './fonts/space-mono-latin-400.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: './fonts/space-mono-latin-700.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  display: 'swap',
  preload: false,
  variable: '--font-space-mono',
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Apply on `<Html className={…}>` in root + signin layouts. */
export const hyphaFontVariables = [
  manrope.variable,
  sora.variable,
  ibmPlexMono.variable,
  hankenGrotesk.variable,
  spaceMono.variable,
].join(' ');
