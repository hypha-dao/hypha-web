export type OpenRequestedKycLinkResult =
  | 'opened'
  | 'opened_in_same_tab'
  | 'nothing_outstanding';

/**
 * Opens a Bridge hosted link that is requested on click.
 *
 * `window.open` after an `await` is blocked by popup blockers, so a blank tab is opened
 * synchronously in the click handler and navigated once the link is known (#2280). If even
 * that tab was blocked, the current tab navigates to the link instead. The URL is used exactly
 * as Bridge returned it, never stored or rewritten, as links can be single-use.
 *
 * An empty url means nothing is outstanding (dedicated links): the blank tab is closed and the
 * caller should refresh status instead. Errors close the blank tab and are rethrown.
 */
export async function openRequestedKycLink(
  requestUrl: () => Promise<string>,
): Promise<OpenRequestedKycLinkResult> {
  const popup = window.open('about:blank', '_blank');
  if (popup) {
    popup.opener = null;
  }

  let url: string;
  try {
    url = await requestUrl();
  } catch (error) {
    popup?.close();
    throw error;
  }

  if (!url) {
    popup?.close();
    return 'nothing_outstanding';
  }

  if (popup) {
    popup.location.href = url;
    return 'opened';
  }
  window.location.assign(url);
  return 'opened_in_same_tab';
}
