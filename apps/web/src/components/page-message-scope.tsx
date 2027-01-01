import { BootGate } from './boot-gate';

/**
 * `data-boot-page` is in the HTML of the route segment, so it reaches the
 * document together with the screen. On a server-painted screen the opening
 * frame leaves on it by a style rule, before any script runs (`BootFrame`).
 *
 * Marks the page gate once the route segment has committed. Message catalogs
 * now live on the root LocalizedIntlProvider — chrome (MobileTabBar, deferred
 * panels) and page content share one tree, so a trimmed shell cannot omit
 * namespaces the tab bar reads.
 */
export async function PageMessageScope({
  children,
}: {
  locale: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <span data-boot-page="" hidden />
      <BootGate id="page" />
      {children}
    </>
  );
}
