import { describe, expect, it } from 'vitest';

import { isSignalCallThread, isSignalThreadJoin } from '../signal-thread-join';

describe('isSignalThreadJoin', () => {
  it('treats a signal opened with its space slug as a signal thread', () => {
    expect(
      isSignalThreadJoin({
        coherenceSlug: 'fix-the-roof',
        spaceSlug: 'hypha',
        isPublic: false,
      }),
    ).toBe(true);
  });

  it('treats a signal opened without a space slug as a signal thread', () => {
    expect(
      isSignalThreadJoin({
        coherenceSlug: 'fix-the-roof',
        spaceSlug: null,
        isPublic: false,
      }),
    ).toBe(true);
  });

  it('leaves space channels on the space room path', () => {
    expect(
      isSignalThreadJoin({
        coherenceSlug: '',
        spaceSlug: 'hypha',
        isPublic: false,
      }),
    ).toBe(false);
    expect(
      isSignalThreadJoin({
        coherenceSlug: 'hypha',
        spaceSlug: 'hypha',
        isPublic: false,
      }),
    ).toBe(false);
  });

  it('never treats a public channel as a signal thread', () => {
    expect(
      isSignalThreadJoin({
        coherenceSlug: 'fix-the-roof',
        spaceSlug: 'hypha',
        isPublic: true,
      }),
    ).toBe(false);
  });
});

describe('isSignalCallThread', () => {
  const thread = {
    coherenceSlug: 'fix-the-roof',
    spaceSlug: 'hypha',
    isPublic: false,
  };

  it('is a signal call for a signal thread, with or without the signal channel', () => {
    expect(isSignalCallThread({ ...thread, channel: 'signal' })).toBe(true);
    expect(isSignalCallThread({ ...thread, channel: null })).toBe(true);
    expect(isSignalCallThread({ ...thread, channel: undefined })).toBe(true);
  });

  it('is not a signal call in a quest discussion, which has a slug too', () => {
    expect(isSignalThreadJoin(thread)).toBe(true);
    expect(isSignalCallThread({ ...thread, channel: 'quest' })).toBe(false);
  });

  it('is not a signal call on a public room or a space channel', () => {
    expect(
      isSignalCallThread({ ...thread, isPublic: true, channel: null }),
    ).toBe(false);
    expect(
      isSignalCallThread({ ...thread, coherenceSlug: '', channel: 'space' }),
    ).toBe(false);
  });
});
