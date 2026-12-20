// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SpaceGroupCallState } from '@hypha-platform/core/client';

import { useCallAwayControls } from '../use-call-away-controls';

afterEach(cleanup);

function mount({
  localAway = false,
  deviceAway = localAway,
  isMicrophoneMuted = false,
}: {
  localAway?: boolean;
  deviceAway?: boolean;
  isMicrophoneMuted?: boolean;
} = {}) {
  const setAway = vi.fn();
  const mic = vi.fn(async (_muted: boolean) => true);
  const camera = vi.fn(async (_muted: boolean) => true);
  const hook = renderHook(
    (props: {
      callState: SpaceGroupCallState;
      localAway: boolean;
      deviceAway?: boolean;
    }) =>
      useCallAwayControls({
        deviceAway: props.localAway,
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
        deviceAway,
      } as {
        callState: SpaceGroupCallState;
        localAway: boolean;
        deviceAway?: boolean;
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
    let land = (_applied: boolean) => {};
    mic.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (land = resolve)),
    );
    await act(async () => hook.result.current.toggleAway());
    expect(mic).toHaveBeenCalledWith(true);
    expect(setAway).not.toHaveBeenCalled();
    await act(async () => land(true));
    expect(setAway.mock.calls).toEqual([[true]]);
  });

  it('stays when the mic is still live after muting', async () => {
    const { hook, setAway, mic } = mount();
    mic.mockResolvedValueOnce(false);
    await act(async () => hook.result.current.toggleAway());
    expect(mic).toHaveBeenCalledWith(true);
    expect(setAway).not.toHaveBeenCalled();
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

  it('does not mute for an Away on the person’s other device', async () => {
    const { hook, mic } = mount();
    hook.rerender({ callState: 'connecting', localAway: false });
    hook.rerender({
      callState: 'connected',
      localAway: true,
      deviceAway: false,
    });
    expect(mic).not.toHaveBeenCalled();
  });

  it('ends Away when the mic will not mute after a join', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, setAway, mic } = mount();
    hook.rerender({ callState: 'connecting', localAway: true });
    mic.mockRejectedValueOnce(new Error('busy'));
    await act(async () =>
      hook.rerender({ callState: 'connected', localAway: true }),
    );
    expect(setAway.mock.calls).toEqual([[false]]);
    warn.mockRestore();
  });

  it('does not mute over an unmute newer than Away', async () => {
    const { hook, setAway, mic } = mount({ isMicrophoneMuted: true });
    const land: (() => void)[] = [];
    mic.mockImplementation(
      () => new Promise<boolean>((resolve) => land.push(() => resolve(true))),
    );
    await act(async () => {
      void hook.result.current.setMicrophoneMuted(false);
      hook.result.current.toggleAway();
      void hook.result.current.setMicrophoneMuted(false);
      for (const go of land) go();
    });
    expect(mic.mock.calls).toEqual([[false], [false]]);
    expect(setAway).not.toHaveBeenCalledWith(true);
  });

  it('ends Away when the mic is still live after the mute of a join', async () => {
    const { hook, setAway, mic } = mount();
    hook.rerender({ callState: 'connecting', localAway: true });
    mic.mockResolvedValueOnce(false);
    await act(async () =>
      hook.rerender({ callState: 'connected', localAway: true }),
    );
    expect(setAway.mock.calls).toEqual([[false]]);
  });

  it('waits for every unmute under way before going Away', async () => {
    const { hook, setAway, mic } = mount({ isMicrophoneMuted: true });
    const land: (() => void)[] = [];
    const held = () =>
      new Promise<boolean>((resolve) => land.push(() => resolve(true)));
    mic.mockImplementationOnce(held).mockImplementationOnce(held);
    await act(async () => {
      void hook.result.current.setMicrophoneMuted(false);
      void hook.result.current.setMicrophoneMuted(false);
      hook.result.current.toggleAway();
    });
    await act(async () => land[1]!());
    expect(mic.mock.calls).toEqual([[false], [false]]);
    await act(async () => land[0]!());
    expect(mic.mock.calls).toEqual([[false], [false], [true]]);
    expect(setAway.mock.calls).toEqual([[true]]);
  });

  it('keeps a newer Away when the mute of an earlier join fails late', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, setAway, mic } = mount();
    let fail = () => {};
    mic.mockImplementationOnce(
      () =>
        new Promise<boolean>(
          (_, reject) => (fail = () => reject(new Error('busy'))),
        ),
    );
    hook.rerender({ callState: 'connecting', localAway: true });
    hook.rerender({ callState: 'connected', localAway: true });
    await act(async () => hook.result.current.toggleAway());
    hook.rerender({ callState: 'connected', localAway: false });
    await act(async () => hook.result.current.toggleAway());
    await act(async () => fail());
    expect(setAway.mock.calls).toEqual([[false], [true]]);
    warn.mockRestore();
  });

  it('keeps Away when the mute from before a reconnect fails after it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { hook, setAway, mic } = mount();
    let fail = () => {};
    mic.mockImplementationOnce(
      () =>
        new Promise<boolean>(
          (_, reject) => (fail = () => reject(new Error('busy'))),
        ),
    );
    for (const callState of ['connecting', 'connected'] as const) {
      hook.rerender({ callState, localAway: true });
    }
    for (const callState of ['connecting', 'connected'] as const) {
      hook.rerender({ callState, localAway: true });
    }
    expect(mic).toHaveBeenCalledTimes(2);
    await act(async () => fail());
    expect(setAway).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
