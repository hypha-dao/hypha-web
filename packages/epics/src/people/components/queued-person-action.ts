import type { MemberHomeOpenChat } from './member-home-people';

/**
 * Chat and call handlers register only after the people chunk mounts.
 * A tap that arrives first waits for that handler instead of no-op'ing.
 */
export function createQueuedPersonAction() {
  let handler: MemberHomeOpenChat | null = null;
  const waiters: Array<(ready: MemberHomeOpenChat) => void> = [];

  return {
    register(next: MemberHomeOpenChat) {
      handler = next;
      const pending = waiters.splice(0, waiters.length);
      for (const resume of pending) resume(next);
    },
    invoke: ((person) => {
      if (handler) return handler(person);
      return new Promise<boolean>((resolve, reject) => {
        waiters.push((ready) => {
          try {
            Promise.resolve(ready(person)).then(resolve, reject);
          } catch (error) {
            reject(error);
          }
        });
      });
    }) satisfies MemberHomeOpenChat,
    /** Drop taps still waiting, for example when home unmounts first. */
    cancel() {
      const pending = waiters.splice(0, waiters.length);
      for (const resume of pending) {
        resume(async () => false);
      }
    },
  };
}

/**
 * Wraps person actions so `onHandedOff` runs once an action resolves with the
 * person's conversation open beside the caller: the action reported it with
 * `mark()` (including Start a conversation, which resolves false) or resolved
 * true. A failed action leaves the caller as it was. `invalidate()` (the
 * caller closed or unmounted) stops actions already running from handing off,
 * so one that finishes after a reopen cannot close it.
 */
export function createPersonHandoff(onHandedOff: () => void) {
  let generation = 0;
  let markedIn: number | null = null;
  return {
    mark() {
      markedIn = generation;
    },
    invalidate() {
      generation += 1;
    },
    wrap(action: MemberHomeOpenChat): MemberHomeOpenChat {
      return async (person) => {
        const started = generation;
        markedIn = null;
        const opened = await action(person);
        const handedOff = opened || markedIn === started;
        if (handedOff) markedIn = null;
        if (handedOff && generation === started) onHandedOff();
        return opened;
      };
    },
  };
}
