/**
 * The member's stored layout choices (#2597): one used without a screen share, one with.
 * A share start reads the share choice and never writes either, so the camera choice comes back
 * when the share ends.
 *
 * Two scopes, each with its own pair of keys:
 * - `large` (maximized, full screen): the full lists, `hypha.call.layout.camera` / `.share`;
 * - `compact` (dock, Document PiP, phone): a short list that works in a small window,
 *   `hypha.call.layout.compact.camera` / `.compact.share`. A choice made in the dock never
 *   changes the maximized one (a speaker view picked for a 480 px dock is rarely what the member
 *   wants on a full screen), and the other way round.
 */
import {
  CALL_CAMERA_LAYOUT_IDS,
  CALL_SHARE_LAYOUT_IDS,
  type CallCameraLayoutId,
  type CallShareLayoutId,
} from './call-layout-solver';

export const CALL_LAYOUT_CAMERA_LS_KEY = 'hypha.call.layout.camera';
export const CALL_LAYOUT_SHARE_LS_KEY = 'hypha.call.layout.share';
export const CALL_LAYOUT_COMPACT_CAMERA_LS_KEY =
  'hypha.call.layout.compact.camera';
export const CALL_LAYOUT_COMPACT_SHARE_LS_KEY =
  'hypha.call.layout.compact.share';

/** Which windows a choice belongs to (see the file comment). */
export type CallLayoutScope = 'large' | 'compact';

/** The layouts offered in the dock, the PiP and on a phone, without a share. */
export const CALL_COMPACT_CAMERA_LAYOUT_IDS: readonly CallCameraLayoutId[] = [
  'auto',
  'grid',
  'speaker',
  'focus',
];

/** The layouts offered in the dock, the PiP and on a phone, with a share. */
export const CALL_COMPACT_SHARE_LAYOUT_IDS: readonly CallShareLayoutId[] = [
  'auto',
  'shareStrip',
  'focus',
];

/** The camera layouts a window offers. */
export function callCameraLayoutIds(
  scope: CallLayoutScope,
): readonly CallCameraLayoutId[] {
  return scope === 'compact'
    ? CALL_COMPACT_CAMERA_LAYOUT_IDS
    : CALL_CAMERA_LAYOUT_IDS;
}

/** The share layouts a window offers. */
export function callShareLayoutIds(
  scope: CallLayoutScope,
): readonly CallShareLayoutId[] {
  return scope === 'compact'
    ? CALL_COMPACT_SHARE_LAYOUT_IDS
    : CALL_SHARE_LAYOUT_IDS;
}

/** A choice the window does not offer (a stale or hand-edited value) is automatic. */
export function sanitizeCallLayoutChoices(
  choices: CallLayoutChoices,
  scope: CallLayoutScope,
): CallLayoutChoices {
  return {
    camera: callCameraLayoutIds(scope).includes(choices.camera)
      ? choices.camera
      : 'auto',
    share: callShareLayoutIds(scope).includes(choices.share)
      ? choices.share
      : 'auto',
  };
}

function keysFor(scope: CallLayoutScope): { camera: string; share: string } {
  return scope === 'compact'
    ? {
        camera: CALL_LAYOUT_COMPACT_CAMERA_LS_KEY,
        share: CALL_LAYOUT_COMPACT_SHARE_LS_KEY,
      }
    : { camera: CALL_LAYOUT_CAMERA_LS_KEY, share: CALL_LAYOUT_SHARE_LS_KEY };
}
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
  scope: CallLayoutScope = 'large',
): CallLayoutChoices {
  if (!store) return DEFAULT_CALL_LAYOUT_CHOICES;
  try {
    /** The old key was the full view's: it only ever feeds the large choice. */
    if (scope === 'large') migrateLegacyCallLayoutChoice(store);
    const keys = keysFor(scope);
    return sanitizeCallLayoutChoices(
      {
        camera: parseCallCameraLayout(store.getItem(keys.camera)),
        share: parseCallShareLayout(store.getItem(keys.share)),
      },
      scope,
    );
  } catch {
    return DEFAULT_CALL_LAYOUT_CHOICES;
  }
}

export function persistCallLayoutChoice(
  which: 'camera' | 'share',
  id: CallCameraLayoutId | CallShareLayoutId,
  store: StorageLike | null = storage(),
  scope: CallLayoutScope = 'large',
): void {
  if (!store) return;
  try {
    store.setItem(keysFor(scope)[which], id);
  } catch {
    /* private mode, quota */
  }
}
