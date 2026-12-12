import {
  parseSignalTimeFrame,
  type SignalTimeFrame,
} from '@hypha-platform/core/client';

export const SIGNAL_TIME_FRAME_QUERY_KEY = 't';
/** Earlier `?top=7d|30d|all` links still open on the matching time frame. */
export const LEGACY_TOP_WINDOW_QUERY_KEY = 'top';

/**
 * Shared-link `?top=` windows must land on `t` before any other query edit
 * drops `top`. That includes windows that map onto the default (`7d`, `now`),
 * otherwise the next replace falls back to a saved preference.
 */
export function replaceSignalFeedQuery(
  search: string,
  key: string,
  value: string,
  defaultValue: string,
): URLSearchParams {
  const params = new URLSearchParams(search);
  const legacyTop = params.get(LEGACY_TOP_WINDOW_QUERY_KEY);
  if (legacyTop != null) {
    params.delete(LEGACY_TOP_WINDOW_QUERY_KEY);
    if (!params.has(SIGNAL_TIME_FRAME_QUERY_KEY)) {
      params.set(SIGNAL_TIME_FRAME_QUERY_KEY, parseSignalTimeFrame(legacyTop));
    }
  }
  if (value === defaultValue) params.delete(key);
  else params.set(key, value);
  return params;
}

/** `t`, then the older `top` param, then this browser's stored window. */
export function resolveSignalFeedTimeFrame(
  timeFrameParam: string | null,
  legacyTopParam: string | null,
  storedTimeFrame: SignalTimeFrame,
): SignalTimeFrame {
  if (timeFrameParam !== null) return parseSignalTimeFrame(timeFrameParam);
  if (legacyTopParam !== null) return parseSignalTimeFrame(legacyTopParam);
  return storedTimeFrame;
}
