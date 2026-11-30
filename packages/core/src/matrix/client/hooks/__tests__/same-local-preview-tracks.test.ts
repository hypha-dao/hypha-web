import { describe, expect, it } from 'vitest';

import { sameLocalPreviewTracks } from '../livekit-call-helpers';

const stream = (...ids: string[]) => ({
  getTracks: () => ids.map((id) => ({ id } as MediaStreamTrack)),
});

describe('sameLocalPreviewTracks (#2735)', () => {
  it('treats the same tracks in any order as the same preview', () => {
    expect(
      sameLocalPreviewTracks(stream('cam', 'mic'), stream('mic', 'cam')),
    ).toBe(true);
  });

  it('sees a changed, added or removed track', () => {
    expect(
      sameLocalPreviewTracks(stream('cam', 'mic'), stream('cam2', 'mic')),
    ).toBe(false);
    expect(sameLocalPreviewTracks(stream('mic'), stream('cam', 'mic'))).toBe(
      false,
    );
  });

  it('handles absent previews', () => {
    expect(sameLocalPreviewTracks(null, null)).toBe(true);
    expect(sameLocalPreviewTracks(null, stream('mic'))).toBe(false);
    expect(sameLocalPreviewTracks(stream('mic'), null)).toBe(false);
  });
});
