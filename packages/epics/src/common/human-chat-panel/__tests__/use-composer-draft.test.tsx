// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useComposerDraft } from '../use-composer-draft';

afterEach(() => cleanup());

function mountDraft() {
  let renders = 0;
  const view = renderHook(() => {
    renders += 1;
    return useComposerDraft();
  });
  return { view, renders: () => renders };
}

describe('useComposerDraft', () => {
  it('remembers keystrokes without rendering the host', () => {
    const { view, renders } = mountDraft();
    const before = renders();

    act(() => {
      view.result.current.onType('h');
      view.result.current.onType('he');
      view.result.current.onType('hello-sentinel');
    });

    expect(renders()).toBe(before);
    expect(view.result.current.read()).toBe('hello-sentinel');
    // The host's copy is not what the person typed.
    expect(view.result.current.value).toBe('');
    expect(view.result.current.resetId).toBe(0);
  });

  it('replaces the text and tells the composer to copy it in', () => {
    const { view } = mountDraft();
    act(() => view.result.current.onType('typed-sentinel'));

    act(() => view.result.current.replace('edited-sentinel'));

    expect(view.result.current.value).toBe('edited-sentinel');
    expect(view.result.current.read()).toBe('edited-sentinel');
    expect(view.result.current.resetId).toBe(1);
  });

  it('bumps the reset id when the replacement equals the last one', () => {
    // Send clears to '' while the host copy is already ''. Without a new id
    // the composer would keep what the person typed.
    const { view } = mountDraft();
    act(() => view.result.current.onType('typed-sentinel'));

    act(() => view.result.current.replace(''));

    expect(view.result.current.value).toBe('');
    expect(view.result.current.read()).toBe('');
    expect(view.result.current.resetId).toBe(1);
  });

  it('keeps its callbacks stable across renders', () => {
    const { view } = mountDraft();
    const first = view.result.current;

    act(() => first.replace('again-sentinel'));

    expect(view.result.current.read).toBe(first.read);
    expect(view.result.current.onType).toBe(first.onType);
    expect(view.result.current.replace).toBe(first.replace);
  });
});
