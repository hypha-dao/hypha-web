// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';

import {
  callMediaElementHasVideoTrack,
  resolveCallMediaOnVisible,
} from '../call-media-visibility';

describe('resolveCallMediaOnVisible (#2735)', () => {
  it('leaves media that is still playing the current source alone', () => {
    expect(
      resolveCallMediaOnVisible({
        hasSource: true,
        sourceIsCurrent: true,
        paused: false,
      }),
    ).toBe('none');
  });

  it('only resumes media the browser paused', () => {
    expect(
      resolveCallMediaOnVisible({
        hasSource: true,
        sourceIsCurrent: true,
        paused: true,
      }),
    ).toBe('play');
  });

  it('re-attaches when the source is missing or stale', () => {
    expect(
      resolveCallMediaOnVisible({
        hasSource: false,
        sourceIsCurrent: false,
        paused: true,
      }),
    ).toBe('rebind');
    expect(
      resolveCallMediaOnVisible({
        hasSource: true,
        sourceIsCurrent: false,
        paused: false,
      }),
    ).toBe('rebind');
  });
});

describe('callMediaElementHasVideoTrack', () => {
  class FakeMediaStream {
    constructor(private readonly ids: string[]) {}
    getVideoTracks() {
      return this.ids.map((id) => ({ id }));
    }
  }

  beforeAll(() => {
    (globalThis as { MediaStream?: unknown }).MediaStream = FakeMediaStream;
  });

  it('matches the attached video track by id', () => {
    const el = {
      srcObject: new FakeMediaStream(['v1']) as unknown as MediaStream,
    };
    expect(callMediaElementHasVideoTrack(el, 'v1')).toBe(true);
    expect(callMediaElementHasVideoTrack(el, 'v2')).toBe(false);
  });

  it('is false without a source or a track id', () => {
    expect(callMediaElementHasVideoTrack({ srcObject: null }, 'v1')).toBe(
      false,
    );
    expect(
      callMediaElementHasVideoTrack(
        { srcObject: new FakeMediaStream(['v1']) as unknown as MediaStream },
        undefined,
      ),
    ).toBe(false);
  });
});
