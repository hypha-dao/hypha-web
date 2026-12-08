import { BootGate } from './boot-gate';

/**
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
      <BootGate id="page" />
      {children}
    </>
  );
}
