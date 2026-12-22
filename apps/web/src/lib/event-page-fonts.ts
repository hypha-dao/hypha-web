import localFont from 'next/font/local';

/**
 * Fonts a hosted event page may use, as `var(--font-manrope)` and `var(--font-inter)`. They load
 * from the document because browsers ignore `@font-face` inside a shadow root.
 */
const manrope = localFont({
  src: './fonts/manrope-latin.woff2',
  display: 'swap',
  weight: '200 800',
  variable: '--font-manrope',
});

const inter = localFont({
  src: './fonts/inter-latin.woff2',
  display: 'swap',
  weight: '400 700',
  variable: '--font-inter',
});

export const eventPageFontVariables = `${manrope.variable} ${inter.variable}`;
