/**
 * The one address of a signal: its own page. The page opens the discussion on
 * arrival, so no `?signal=` is needed. `msg` points at one message in it, and
 * `joinCall` asks the page to join the call.
 */
export function signalPath(
  lang: string,
  spaceSlug: string,
  signalSlug: string,
  options: { msg?: string | null; joinCall?: boolean } = {},
): string {
  const base = `/${lang}/dho/${spaceSlug}/coherence/signal/${encodeURIComponent(
    signalSlug,
  )}`;
  const params = new URLSearchParams();
  const msg = options.msg?.trim();
  if (msg) params.set('msg', msg);
  if (options.joinCall) params.set('joinCall', '1');
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}
