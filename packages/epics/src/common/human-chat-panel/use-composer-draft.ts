'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * Composer text for a host that should not render on every keystroke.
 *
 * Pass `value` and `resetId` to `HumanChatPanelChatBar` (`value`,
 * `composerResetId`) and `onType` as its `onChange`. The composer then keeps
 * its own draft. `value` only changes when the host replaces the text (send,
 * edit, a prompt chip), and `read()` returns what the composer holds now.
 */
export function useComposerDraft(): {
  /** Text last set by the host. Not what the person is typing. */
  value: string;
  /** Bumped on every `replace`, so the composer copies `value` in. */
  resetId: number;
  /** Text in the composer now. */
  read: () => string;
  /** Keystrokes: remembered, no render. */
  onType: (next: string) => void;
  /** Replace the text from outside the composer. */
  replace: (next: string) => void;
} {
  const [value, setValue] = useState('');
  const currentRef = useRef(value);
  const [resetId, setResetId] = useState(0);
  const read = useCallback(() => currentRef.current, []);
  const onType = useCallback((next: string) => {
    currentRef.current = next;
  }, []);
  const replace = useCallback((next: string) => {
    currentRef.current = next;
    setValue(next);
    setResetId((id) => id + 1);
  }, []);
  return { value, resetId, read, onType, replace };
}
