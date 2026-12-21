'use client';

import { useEffect, useMemo, useRef } from 'react';

import {
  createPersonHandoff,
  createQueuedPersonAction,
} from './queued-person-action';

/** A tap that lands before the people chunk registers its handler waits for it. */
function usePersonAction() {
  const queue = useRef<ReturnType<typeof createQueuedPersonAction> | null>(
    null,
  );
  if (!queue.current) queue.current = createQueuedPersonAction();
  const current = queue.current;
  useEffect(() => () => current.cancel(), [current]);
  return current;
}

/**
 * Chat, call and video taps for the Hypha AI modal, which stays mounted after
 * its first open. Taps still waiting for the people chunk are dropped when the
 * modal closes, so none can fire on a later open. `reach` runs `onHandedOff`
 * once an action has opened the person's conversation beside the modal, unless
 * the modal closed (or unmounted) while that action was still running.
 */
export function useMemberHomePersonActions({
  open,
  onHandedOff,
}: {
  open: boolean;
  onHandedOff: () => void;
}) {
  const chat = usePersonAction();
  const call = usePersonAction();
  const video = usePersonAction();
  const handedOffRef = useRef(onHandedOff);
  handedOffRef.current = onHandedOff;
  const handoff = useMemo(
    () => createPersonHandoff(() => handedOffRef.current()),
    [],
  );
  useEffect(() => {
    if (open) return;
    handoff.invalidate();
    chat.cancel();
    call.cancel();
    video.cancel();
  }, [open, handoff, chat, call, video]);
  useEffect(() => () => handoff.invalidate(), [handoff]);

  const reach = useMemo(
    () => ({
      chat: handoff.wrap(chat.invoke),
      call: handoff.wrap(call.invoke),
      video: handoff.wrap(video.invoke),
    }),
    [handoff, chat, call, video],
  );
  return { chat, call, video, reach, markHandoff: handoff.mark };
}
