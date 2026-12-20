import { describe, expect, it } from 'vitest';
import { isGifUpload } from '@hypha-platform/ui';

describe('isGifUpload', () => {
  it('keeps a gif out of the still-image crop', () => {
    expect(isGifUpload({ type: 'image/gif', name: 'banner.gif' })).toBe(true);
    expect(isGifUpload({ type: '', name: 'banner.GIF' })).toBe(true);
    expect(
      isGifUpload({ type: 'application/octet-stream', name: 'banner.gif' }),
    ).toBe(true);
    expect(isGifUpload({ type: 'image/png', name: 'banner.gif' })).toBe(false);
    expect(isGifUpload({ type: 'image/png', name: 'banner.png' })).toBe(false);
    expect(isGifUpload({ type: 'image/jpeg', name: 'photo.jpg' })).toBe(false);
  });
});
