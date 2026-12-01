import { describe, expect, it } from 'vitest';
import {
  CALL_LAYOUT_CAMERA_LS_KEY,
  CALL_LAYOUT_SHARE_LS_KEY,
  LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY,
  persistCallLayoutChoice,
  readCallLayoutChoices,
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
