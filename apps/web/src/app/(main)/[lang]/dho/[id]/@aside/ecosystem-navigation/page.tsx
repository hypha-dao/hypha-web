/**
 * The Ecosystem screen's own URL: no overlay. This static folder already holds
 * `space/create`, so `[tab]` does not match `/ecosystem-navigation`. Without
 * this page, a soft navigation here keeps Configure Space open, and Close
 * cannot dismiss it.
 */
export default function EcosystemNavigationAsidePage() {
  return null;
}
