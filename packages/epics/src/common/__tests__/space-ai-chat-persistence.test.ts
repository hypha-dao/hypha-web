import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  clearSpaceAiChatMessages,
  readSpaceAiChatMessages,
  saveSpaceAiChatMessages,
  SPACE_AI_CHAT_UPDATED_EVENT,
} from '../space-ai-chat-persistence';

describe('space-ai-chat-persistence', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    const listeners = new Map<string, Set<EventListener>>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
    vi.stubGlobal('window', {
      sessionStorage: globalThis.sessionStorage,
      dispatchEvent: (event: Event) => {
        for (const listener of listeners.get(event.type) ?? []) {
          listener(event);
        }
        return true;
      },
      addEventListener: (type: string, listener: EventListener) => {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, listener: EventListener) => {
        listeners.get(type)?.delete(listener);
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists and restores chat messages per space slug', () => {
    saveSpaceAiChatMessages('treetop', [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ]);

    expect(readSpaceAiChatMessages('treetop')).toEqual([
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ]);
    expect(readSpaceAiChatMessages('other-space')).toBeUndefined();
  });

  it('clears stored messages for a space', () => {
    saveSpaceAiChatMessages('treetop', [
      { id: 'm1', role: 'assistant', parts: [] },
    ]);
    clearSpaceAiChatMessages('treetop');
    expect(readSpaceAiChatMessages('treetop')).toBeUndefined();
  });

  it('notifies the same tab when the shared transcript changes', () => {
    const seen: Array<{ spaceSlug: string; messageCount: number }> = [];
    window.addEventListener(SPACE_AI_CHAT_UPDATED_EVENT, ((event: Event) => {
      const detail = (event as CustomEvent).detail as {
        spaceSlug: string;
        messageCount: number;
      };
      seen.push(detail);
    }) as EventListener);

    saveSpaceAiChatMessages('treetop', [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ]);
    clearSpaceAiChatMessages('treetop');

    expect(seen).toEqual([
      { spaceSlug: 'treetop', messageCount: 1 },
      { spaceSlug: 'treetop', messageCount: 0 },
    ]);
  });
});
