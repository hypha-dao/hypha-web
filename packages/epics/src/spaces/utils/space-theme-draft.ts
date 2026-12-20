import type {
  SpaceTheme,
  SpaceThemeTemplate,
} from '@hypha-platform/core/space/theme';

const DRAFT_PREFIX = 'hypha.space-theme-draft:';

export type SpaceThemeDraft = {
  link: string;
  note: string;
  videoUrl: string;
  showVideo: boolean;
  choice: SpaceThemeTemplate | null;
  brandDraft: SpaceTheme | null;
  files: File[];
  documents: File[];
};

const EMPTY_DRAFT: SpaceThemeDraft = {
  link: '',
  note: '',
  videoUrl: '',
  showVideo: false,
  choice: null,
  brandDraft: null,
  files: [],
  documents: [],
};

const fileDrafts = new Map<string, { files: File[]; documents: File[] }>();

function storageKey(spaceSlug: string): string {
  return `${DRAFT_PREFIX}${spaceSlug}`;
}

function asTemplate(value: unknown): SpaceThemeTemplate | null {
  return value === 'hypha' || value === 'energy' || value === 'brand'
    ? value
    : null;
}

function asBrandDraft(value: unknown): SpaceTheme | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const draft = value as SpaceTheme;
  if (draft.template !== 'brand') return null;
  if (
    draft.button !== 'square' &&
    draft.button !== 'soft' &&
    draft.button !== 'pill'
  ) {
    return null;
  }
  return draft;
}

function readStoredText(
  spaceSlug: string,
): Omit<SpaceThemeDraft, 'files' | 'documents'> {
  if (typeof window === 'undefined') {
    return {
      link: '',
      note: '',
      videoUrl: '',
      showVideo: false,
      choice: null,
      brandDraft: null,
    };
  }
  try {
    const raw = window.sessionStorage.getItem(storageKey(spaceSlug));
    if (!raw) {
      return {
        link: '',
        note: '',
        videoUrl: '',
        showVideo: false,
        choice: null,
        brandDraft: null,
      };
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      link: typeof parsed.link === 'string' ? parsed.link : '',
      note: typeof parsed.note === 'string' ? parsed.note : '',
      videoUrl: typeof parsed.videoUrl === 'string' ? parsed.videoUrl : '',
      showVideo: parsed.showVideo === true,
      choice: asTemplate(parsed.choice),
      brandDraft: asBrandDraft(parsed.brandDraft),
    };
  } catch {
    return {
      link: '',
      note: '',
      videoUrl: '',
      showVideo: false,
      choice: null,
      brandDraft: null,
    };
  }
}

export function readSpaceThemeDraft(spaceSlug: string): SpaceThemeDraft {
  const stored = fileDrafts.get(spaceSlug);
  return {
    ...EMPTY_DRAFT,
    ...readStoredText(spaceSlug),
    files: stored?.files ?? [],
    documents: stored?.documents ?? [],
  };
}

export function writeSpaceThemeDraft(
  spaceSlug: string,
  draft: SpaceThemeDraft,
): void {
  fileDrafts.set(spaceSlug, {
    files: draft.files,
    documents: draft.documents,
  });
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      storageKey(spaceSlug),
      JSON.stringify({
        link: draft.link,
        note: draft.note,
        videoUrl: draft.videoUrl,
        showVideo: draft.showVideo,
        choice: draft.choice,
        brandDraft: draft.brandDraft,
      }),
    );
  } catch {
    // Ignore a full or blocked session store; the in-memory files still remain.
  }
}
