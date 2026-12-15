import { describe, expect, it } from 'vitest';
import { resolveRecordingUploadSpaceSlug } from '../call-recording-upload-context';

describe('resolveRecordingUploadSpaceSlug', () => {
  const pinned = { spaceSlug: 'space-a', roomId: '!a:server' };

  it('prefers the pinned slug over a different latest slug for the recorded room', () => {
    expect(
      resolveRecordingUploadSpaceSlug({
        latestSpaceSlug: 'space-b',
        pinned,
        recordedRoomId: '!a:server',
      }),
    ).toBe('space-a');
  });

  it('uses the latest slug when the pin is for another room', () => {
    expect(
      resolveRecordingUploadSpaceSlug({
        latestSpaceSlug: 'space-b',
        pinned,
        recordedRoomId: '!b:server',
      }),
    ).toBe('space-b');
  });

  it('uses the latest slug when there is no pin', () => {
    expect(
      resolveRecordingUploadSpaceSlug({
        latestSpaceSlug: 'space-b',
        pinned: null,
        recordedRoomId: '!b:server',
      }),
    ).toBe('space-b');
  });

  it('falls back to the pinned slug when there is no latest slug', () => {
    expect(
      resolveRecordingUploadSpaceSlug({
        latestSpaceSlug: null,
        pinned,
        recordedRoomId: '!other:server',
      }),
    ).toBe('space-a');
  });

  it('returns null when nothing is known', () => {
    expect(
      resolveRecordingUploadSpaceSlug({
        latestSpaceSlug: ' ',
        pinned: null,
        recordedRoomId: null,
      }),
    ).toBeNull();
  });
});
