// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useCallMyceliumLoop } from '../call-mycelium-loop';
import {
  installManualFrames,
  installManualVisibility,
  type ManualFrames,
  type ManualVisibility,
} from './call-mycelium-test-kit';

/** #2597 Step E: the one animation loop of the mycelium layer. */

let frames: ManualFrames;
let visibility: ManualVisibility;

function Probe({
  frame,
  active,
}: {
  frame: (nowMs: number) => void;
  active: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useCallMyceliumLoop(ref, frame, active);
  return <div ref={ref} />;
}

beforeEach(() => {
  frames = installManualFrames();
  visibility = installManualVisibility();
});

afterEach(() => {
  cleanup();
  visibility.restore();
  frames.restore();
});

describe('useCallMyceliumLoop', () => {
  it('calls the frame once per animation frame, with its timestamp, one request at a time', () => {
    const seen: number[] = [];
    const frame = (nowMs: number) => seen.push(nowMs);
    render(<Probe frame={frame} active />);
    expect(frames.pending()).toBe(1);
    frames.step(1000);
    frames.step(1016);
    frames.step(1033);
    expect(seen).toEqual([1000, 1016, 1033]);
    expect(frames.pending()).toBe(1);
    expect(frames.requested()).toBe(4);
  });

  it('requests nothing while inactive, and stops when it turns inactive', () => {
    const seen: number[] = [];
    const frame = (nowMs: number) => seen.push(nowMs);
    const view = render(<Probe frame={frame} active={false} />);
    expect(frames.requested()).toBe(0);
    view.rerender(<Probe frame={frame} active />);
    expect(frames.pending()).toBe(1);
    frames.step(10);
    view.rerender(<Probe frame={frame} active={false} />);
    expect(frames.pending()).toBe(0);
    frames.step(20);
    expect(seen).toEqual([10]);
  });

  it('pauses in a hidden tab (the pending frame is cancelled) and resumes when shown', () => {
    const seen: number[] = [];
    const frame = (nowMs: number) => seen.push(nowMs);
    render(<Probe frame={frame} active />);
    frames.step(100);
    expect(frames.pending()).toBe(1);

    visibility.set('hidden');
    expect(frames.pending()).toBe(0);
    const requestedWhileHidden = frames.requested();
    frames.step(200);
    expect(seen).toEqual([100]);
    expect(frames.requested()).toBe(requestedWhileHidden);

    visibility.set('visible');
    expect(frames.pending()).toBe(1);
    /** A second "visible" does not stack a second loop. */
    visibility.set('visible');
    expect(frames.pending()).toBe(1);
    frames.step(300);
    expect(seen).toEqual([100, 300]);
  });

  it('does not start in a tab that is already hidden', () => {
    visibility.set('hidden');
    render(<Probe frame={() => {}} active />);
    expect(frames.requested()).toBe(0);
    visibility.set('visible');
    expect(frames.pending()).toBe(1);
  });

  it('cleans up on unmount: no pending frame, no listener left behind', () => {
    const seen: number[] = [];
    const frame = (nowMs: number) => seen.push(nowMs);
    const view = render(<Probe frame={frame} active />);
    frames.step(1);
    view.unmount();
    expect(frames.pending()).toBe(0);
    const requested = frames.requested();
    visibility.set('hidden');
    visibility.set('visible');
    frames.step(2);
    expect(frames.requested()).toBe(requested);
    expect(seen).toEqual([1]);
  });
});
