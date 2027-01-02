const TIMED_OUT = Symbol('timed-out');

/**
 * The promise's value, or `undefined` when it fails or takes longer than
 * `waitMs`. For a server read that only saves the browser a request: the page
 * never waits long for it and never fails because of it.
 */
export async function within<T>(
  promise: Promise<T>,
  waitMs: number,
): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      promise,
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), waitMs);
      }),
    ]);
    return result === TIMED_OUT ? undefined : result;
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
