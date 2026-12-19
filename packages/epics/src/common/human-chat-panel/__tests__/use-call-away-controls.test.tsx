// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SpaceGroupCallState } from '@hypha-platform/core/client';

import { useCallAwayControls } from '../use-call-away-controls';

afterEach(cleanup);

function mount({ localAway = false, isMicrophoneMuted = false } = {}) {
  const setAway = vi.fn();
  const mic = vi.fn(async (_muted: boolean) => true);
  const camera = vi.fn(async (_muted: boolean) => true);
  const hook = renderHook(
    (props: { callState: SpaceGroupCallState; localAway: boolean }) =>
      useCallAwayControls({
        ...props,
        isMicrophoneMuted,
        setAway,
        setRoomMicrophoneMuted: mic,
        setRoomCameraMuted: camera,
      }),
    {
      initialProps: {
        callState: 'connected' as SpaceGroupCallState,
        localAway,
      },
    },
  );
  return { hook, setAway, mic, camera };
}

describe('useCallAwayControls', () => {
  it('ends Away after the person unmutes or turns the camera on', async () => {
    const { hook, setAway } = mount();
    await act(() => hook.result.current.setMicrophoneMuted(false));
    await act(() => hook.result.current.setCameraMuted(false));
    expect(setAway.mock.calls).toEqual([[false], [false]]);
  });

  it('leaves Away on muting, a failed unmute or a denied camera', async () => {
    const { hook, setAway, mic, camera } = mount();
    await act(() => hook.result.current.setMicrophoneMuted(true));
    mic.mockRejectedValueOnce(new Error('unplugged'));
    await act(() =>
      expect(hook.result.current.setMicrophoneMuted(false)).rejects.toThrow(),
    );
    camera.mockResolvedValueOnce(false);
    await act(() => hook.result.current.setCameraMuted(false));
    expect(setAway).not.toHaveBeenCalled();
  });

  it('mutes before going Away', async () => {
    const { hook, setAway, mic } = mount();
    await act(async () => hook.result.current.toggleAway());
    expect(mic).toHaveBeenCalledWith(true);
    expect(setAway).toHaveBeenCalledWith(true);
  });

  it('stays when the mic will not mute', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, setAway, mic } = mount();
    mic.mockRejectedValueOnce(new Error('busy'));
    await act(async () => hook.result.current.toggleAway());
    expect(setAway).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not go Away, or mute, while the call is not connected', async () => {
    const { hook, setAway, mic } = mount();
    hook.rerender({ callState: 'connecting', localAway: false });
    await act(async () => hook.result.current.toggleAway());
    expect(mic).not.toHaveBeenCalled();
    expect(setAway).not.toHaveBeenCalled();
  });

  it('still goes Away when the call drops while muting', async () => {
    const { hook, setAway, mic } = mount();
    mic.mockImplementationOnce(async () => {
      hook.rerender({ callState: 'connecting', localAway: false });
      return true;
    });
    await act(async () => hook.result.current.toggleAway());
    expect(setAway).toHaveBeenCalledWith(true);
  });

  it('does not go Away when the call ends while muting', async () => {
    const { hook, setAway, mic } = mount();
    mic.mockImplementationOnce(async () => {
      hook.rerender({ callState: 'idle', localAway: false });
      return true;
    });
    await act(async () => hook.result.current.toggleAway());
    expect(setAway).not.toHaveBeenCalled();
  });

  it('keeps a newer Away when an earlier unmute lands, and mutes after it', async () => {
    const { hook, setAway, mic } = mount({ isMicrophoneMuted: true });
    let land = (_applied: boolean) => {};
    mic.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (land = resolve)),
    );
    let unmute: Promise<void>;
    await act(async () => {
      unmute = hook.result.current.setMicrophoneMuted(false);
      hook.result.current.toggleAway();
    });
    expect(mic.mock.calls).toEqual([[false]]);
    await act(async () => {
      land(true);
      await unmute;
    });
    expect(mic.mock.calls).toEqual([[false], [true]]);
    expect(setAway.mock.calls).toEqual([[true]]);
  });

  it('keeps a newer Away when an earlier camera start lands', async () => {
    const { hook, setAway, camera } = mount({ isMicrophoneMuted: true });
    let land = (_applied: boolean) => {};
    camera.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (land = resolve)),
    );
    let start: Promise<void>;
    await act(async () => {
      start = hook.result.current.setCameraMuted(false);
      hook.result.current.toggleAway();
    });
    await act(async () => {
      land(true);
      await start;
    });
    expect(setAway.mock.calls).toEqual([[true]]);
  });

  it('mutes once when a join completes while Away', async () => {
    const { hook, mic } = mount({ localAway: false });
    hook.rerender({ callState: 'connecting', localAway: true });
    expect(mic).not.toHaveBeenCalled();
    hook.rerender({ callState: 'connected', localAway: true });
    hook.rerender({ callState: 'connected', localAway: true });
    expect(mic.mock.calls).toEqual([[true]]);
  });
});
