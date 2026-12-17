import { WL_CALLS_HEADER } from './constants';

/**
 * Voice and video calls on white-label hosts (#2670). Calls use the media
 * servers and send call-started notifications, so they are off unless the
 * host's client turns them on (`calls: true` in its host configuration).
 * Middleware passes that value on as `WL_CALLS_HEADER` (inbound copies are
 * dropped).
 *
 * `WHITE_LABEL_CALLS=off` turns them off on every host at once, whatever the
 * clients say (a kill switch). Unset or any other value leaves each client's
 * setting in charge. Read at request time; the main app never reads it.
 */
export const CALLS_KILL_ENV = 'WHITE_LABEL_CALLS';

export function isCallsKilled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[CALLS_KILL_ENV]?.trim().toLowerCase() === 'off';
}

type HeaderReader = { get(name: string): string | null };

/**
 * Whether a white-label request may make or show calls: the host's client
 * turned them on and the kill switch is not set.
 */
export function isHostCallsOn(
  headers: HeaderReader,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return headers.get(WL_CALLS_HEADER) === 'on' && !isCallsKilled(env);
}
