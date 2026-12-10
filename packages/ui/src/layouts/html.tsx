import { themeBootstrapScript } from '../theme/bootstrap-script';

export const Html: React.FC<{
  children: React.ReactNode;
  className?: string;
  lang?: string;
  /** CSP nonce for the theme bootstrap script (auth pages). */
  nonce?: string;
  /** next-themes storage key. Defaults to `theme`. */
  themeStorageKey?: string;
  /** First paint when nothing is stored. The main app stays light-until-saved. */
  defaultTheme?: 'light' | 'dark';
}> = ({
  children,
  className,
  lang = 'en',
  nonce,
  themeStorageKey,
  defaultTheme,
}) => {
  const htmlClass = [className, defaultTheme === 'dark' ? 'dark' : null]
    .filter(Boolean)
    .join(' ');
  return (
    <html
      lang={lang}
      suppressHydrationWarning
      className={htmlClass || undefined}
    >
      <head>
        <link
          rel="icon"
          href="https://hypha.earth/wp-content/uploads/2023/07/cropped-favicon-32x32.png"
          sizes="32x32"
        />
        <link
          rel="icon"
          href="https://hypha.earth/wp-content/uploads/2023/07/cropped-favicon-192x192.png"
          sizes="192x192"
        />
        {/*
          Runs before body parse/paint. ThemeProvider's own script sits later
          in the tree (after AuthProvider), so the opening splash would
          otherwise flash light even when localStorage theme is dark.
        */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: themeBootstrapScript({
              storageKey: themeStorageKey,
              defaultTheme,
            }),
          }}
        />
      </head>
      <body className="flex flex-col w-full h-screen justify-between">
        {children}
      </body>
    </html>
  );
};
