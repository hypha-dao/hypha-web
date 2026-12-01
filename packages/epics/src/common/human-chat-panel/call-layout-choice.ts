/**
 * The member's two stored layout choices (#2597): one used without a screen share, one with.
 * A share start reads the share choice and never writes either, so the camera choice comes back
 * when the share ends.
 */
import {
  CALL_CAMERA_LAYOUT_IDS,
  CALL_SHARE_LAYOUT_IDS,
  type CallCameraLayoutId,
  type CallShareLayoutId,
} from './call-layout-solver';

export const CALL_LAYOUT_CAMERA_LS_KEY = 'hypha.call.layout.camera';
export const CALL_LAYOUT_SHARE_LS_KEY = 'hypha.call.layout.share';
/** Before #2597: the share layout of the full view only. Migrated once, then removed. */
export const LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY =
  'hypha.callFullViewLayoutMode';

export type CallLayoutChoices = {
  camera: CallCameraLayoutId;
  share: CallShareLayoutId;
};

export const DEFAULT_CALL_LAYOUT_CHOICES: CallLayoutChoices = {
  camera: 'auto',
  share: 'auto',
};

const LEGACY_TO_SHARE: Record<string, CallShareLayoutId> = {
  sideBySide: 'shareSide',
  filmstrip: 'shareStrip',
  speakerTop: 'shareSpeaker',
  pip: 'shareSide',
};

export function parseCallCameraLayout(
  raw: string | null | undefined,
): CallCameraLayoutId {
  return raw && (CALL_CAMERA_LAYOUT_IDS as readonly string[]).includes(raw)
    ? (raw as CallCameraLayoutId)
    : 'auto';
}

export function parseCallShareLayout(
  raw: string | null | undefined,
): CallShareLayoutId {
  return raw && (CALL_SHARE_LAYOUT_IDS as readonly string[]).includes(raw)
    ? (raw as CallShareLayoutId)
    : 'auto';
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function storage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Moves the old full-view share layout into the share choice, once: only when no share choice
 * is stored yet; the old key is removed either way.
 */
export function migrateLegacyCallLayoutChoice(store: StorageLike): void {
  const legacy = store.getItem(LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY);
  if (legacy == null) return;
  if (store.getItem(CALL_LAYOUT_SHARE_LS_KEY) == null) {
    const mapped = LEGACY_TO_SHARE[legacy];
    if (mapped) store.setItem(CALL_LAYOUT_SHARE_LS_KEY, mapped);
  }
  store.removeItem(LEGACY_CALL_FULL_VIEW_LAYOUT_LS_KEY);
}

export function readCallLayoutChoices(
  store: StorageLike | null = storage(),
): CallLayoutChoices {
  if (!store) return DEFAULT_CALL_LAYOUT_CHOICES;
  try {
    migrateLegacyCallLayoutChoice(store);
    return {
      camera: parseCallCameraLayout(store.getItem(CALL_LAYOUT_CAMERA_LS_KEY)),
      share: parseCallShareLayout(store.getItem(CALL_LAYOUT_SHARE_LS_KEY)),
    };
  } catch {
    return DEFAULT_CALL_LAYOUT_CHOICES;
  }
}

export function persistCallLayoutChoice(
  which: 'camera' | 'share',
  id: CallCameraLayoutId | CallShareLayoutId,
  store: StorageLike | null = storage(),
): void {
  if (!store) return;
  try {
    store.setItem(
      which === 'camera' ? CALL_LAYOUT_CAMERA_LS_KEY : CALL_LAYOUT_SHARE_LS_KEY,
      id,
    );
  } catch {
    /* private mode, quota */
  }
}
