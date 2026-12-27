import type { RsvpAnswer, RsvpApi } from './rsvp-api';

/**
 * Seconds before each new try. The wallet of a new account takes a moment. Eight calls in about
 * 80 seconds stay well under the route's 20 a minute, also when the guest starts again at once.
 */
export const PROFILE_WAITS = [2, 3, 5, 8, 13, 20, 30] as const;

/** Asked to wait longer than this, the guest gets the word back instead of a spinner. */
const LONGEST_WAIT = 60;

const WORTH_RETRYING = new Set([
  'wallet_not_ready',
  'account_lookup_failed',
  'internal_error',
  'network',
  'rate_limited',
]);

/** Ends early, with the last answer, when `signal` is aborted. */
function wait(seconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal.aborted) return done();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      done();
    };
    const timer = setTimeout(finish, seconds * 1000);
    signal.addEventListener('abort', finish);
  });
}

/** Creates the profile, asking again while the reason is one that passes by itself. */
export async function finishProfile(
  api: Pick<RsvpApi, 'createProfile'>,
  names: { firstName: string; lastName: string },
  signal: AbortSignal,
): Promise<RsvpAnswer<unknown>> {
  let answer = await api.createProfile(names);
  for (const seconds of PROFILE_WAITS) {
    if (answer.ok || !WORTH_RETRYING.has(answer.error)) return answer;
    const asked = answer.retryAfterSeconds ?? 0;
    if (asked > LONGEST_WAIT) return answer;
    await wait(Math.max(seconds, asked), signal);
    if (signal.aborted) return answer;
    answer = await api.createProfile(names);
  }
  return answer;
}
