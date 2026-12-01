import { describe, expect, it } from 'vitest';
import {
  CALL_LAYOUT_CAMERA_LS_KEY,
  CALL_LAYOUT_COMPACT_CAMERA_LS_KEY,
  CALL_LAYOUT_COMPACT_SHARE_LS_KEY,
  CALL_LAYOUT_SHARE_LS_KEY,
  callCameraLayoutIds,
  callShareLayoutIds,
  LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY,
  persistCallLayoutChoice,
  readCallLayoutChoices,
  sanitizeCallLayoutChoices,
} from '../call-layout-choice';

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('call layout choices', () => {
  it('defaults to automatic for both', () => {
    expect(readCallLayoutChoices(memoryStore())).toEqual({
      camera: 'auto',
      share: 'auto',
    });
  });

  it('migrates the old full-view share layout once, then removes the old key', () => {
    for (const [legacy, share] of [
      ['filmstrip', 'shareStrip'],
      ['sideBySide', 'shareSide'],
      ['speakerTop', 'shareSpeaker'],
      ['pip', 'shareSide'],
    ] as const) {
      const store = memoryStore({
        [LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY]: legacy,
      });
      expect(readCallLayoutChoices(store).share).toBe(share);
      expect(store.data.has(LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY)).toBe(false);
      // the camera choice is not touched by the migration
      expect(store.data.has(CALL_LAYOUT_CAMERA_LS_KEY)).toBe(false);
    }
  });

  it('never lets the old key overwrite a share choice already stored', () => {
    const store = memoryStore({
      [LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY]: 'filmstrip',
      [CALL_LAYOUT_SHARE_LS_KEY]: 'focus',
    });
    expect(readCallLayoutChoices(store).share).toBe('focus');
    expect(store.data.has(LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY)).toBe(false);
  });

  it('keeps the camera and share choices apart', () => {
    const store = memoryStore();
    persistCallLayoutChoice('camera', 'speaker', store);
    persistCallLayoutChoice('share', 'shareStrip', store);
    expect(readCallLayoutChoices(store)).toEqual({
      camera: 'speaker',
      share: 'shareStrip',
    });
    // a share id in the camera key (or garbage) reads as automatic
    store.setItem(CALL_LAYOUT_CAMERA_LS_KEY, 'shareStrip');
    store.setItem(CALL_LAYOUT_SHARE_LS_KEY, 'not-a-layout-sentinel');
    expect(readCallLayoutChoices(store)).toEqual({
      camera: 'auto',
      share: 'auto',
    });
  });
});

describe('compact layout choices (dock, PiP, phone)', () => {
  it('use their own keys: a dock choice never changes the maximized one', () => {
    const store = memoryStore();
    persistCallLayoutChoice('camera', 'grid', store);
    persistCallLayoutChoice('camera', 'speaker', store, 'compact');
    persistCallLayoutChoice('share', 'shareStrip', store, 'compact');
    expect(store.data.get(CALL_LAYOUT_COMPACT_CAMERA_LS_KEY)).toBe('speaker');
    expect(store.data.get(CALL_LAYOUT_COMPACT_SHARE_LS_KEY)).toBe('shareStrip');
    expect(readCallLayoutChoices(store)).toEqual({
      camera: 'grid',
      share: 'auto',
    });
    expect(readCallLayoutChoices(store, 'compact')).toEqual({
      camera: 'speaker',
      share: 'shareStrip',
    });
  });

  it('offer the short lists; anything else reads as automatic', () => {
    expect(callCameraLayoutIds('compact')).toEqual([
      'auto',
      'grid',
      'speaker',
      'focus',
    ]);
    expect(callShareLayoutIds('compact')).toEqual([
      'auto',
      'shareStrip',
      'focus',
    ]);
    const store = memoryStore({
      [CALL_LAYOUT_COMPACT_CAMERA_LS_KEY]: 'mycelium',
      [CALL_LAYOUT_COMPACT_SHARE_LS_KEY]: 'shareSide',
    });
    expect(readCallLayoutChoices(store, 'compact')).toEqual({
      camera: 'auto',
      share: 'auto',
    });
    expect(
      sanitizeCallLayoutChoices(
        { camera: 'sidebar', share: 'shareSpeaker' },
        'compact',
      ),
    ).toEqual({ camera: 'auto', share: 'auto' });
    expect(
      sanitizeCallLayoutChoices(
        { camera: 'sidebar', share: 'shareSpeaker' },
        'large',
      ),
    ).toEqual({ camera: 'sidebar', share: 'shareSpeaker' });
  });

  it('the old full-view key only ever feeds the large choice', () => {
    const store = memoryStore({
      [LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY]: 'filmstrip',
    });
    expect(readCallLayoutChoices(store, 'compact').share).toBe('auto');
    expect(store.data.has(LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY)).toBe(true);
    expect(readCallLayoutChoices(store).share).toBe('shareStrip');
  });
});
