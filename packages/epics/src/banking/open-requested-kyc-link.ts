/**
 * Opens a Bridge hosted link that is requested on click.
 *
 * `window.open` after an `await` is blocked by popup blockers, so a blank tab is opened
 * synchronously in the click handler and navigated once the link is known (#2280). The URL is
 * used exactly as Bridge returned it. It is never stored or rewritten, as links can be single-use.
 *
 * Returns the URL that was opened, or `''` when Bridge returned an empty url (nothing
 * outstanding): the blank tab is closed and the caller should refresh status instead.
 */
export async function openRequestedKycLink(
  requestUrl: () => Promise<string>,
): Promise<string> {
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
    return '';
  }

  if (popup) {
    popup.location.href = url;
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}
