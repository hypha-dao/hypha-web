import {
  SIGNAL_DOCUMENT_ACCEPT,
  SIGNAL_DOCUMENT_LIMIT,
  SIGNAL_IMAGE_ACCEPT,
  SIGNAL_IMAGE_LIMIT,
  SIGNAL_MEDIA_MAX_BYTES,
} from '../../coherence/utils/signal-media';
import {
  resolveSignalVideo,
  signalVideoLinkProblem,
} from '../../coherence/utils/signal-video';

const LIMIT = {
  image: SIGNAL_IMAGE_LIMIT,
  document: SIGNAL_DOCUMENT_LIMIT,
} as const;

const ACCEPT = {
  image: SIGNAL_IMAGE_ACCEPT,
  document: SIGNAL_DOCUMENT_ACCEPT,
} as const;

export type NoteDropKind = keyof typeof LIMIT;

function fileMatchesAccept(file: File, accept: string): boolean {
  const rules = accept
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return rules.some((rule) => {
    if (rule.startsWith('.')) return name.endsWith(rule);
    if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
    return type === rule;
  });
}

export type DroppedNoteFiles = {
  files: File[];
  tooLarge: boolean;
};

/** Keep dropped files that match one signal media kind, within the cap. */
export function takeDroppedNoteFiles(
  existing: File[],
  keptCount: number,
  incoming: File[],
  kind: NoteDropKind,
): DroppedNoteFiles {
  const room = Math.max(0, LIMIT[kind] - keptCount - existing.length);
  const accepted: File[] = [];
  let tooLarge = false;
  for (const file of incoming) {
    if (!fileMatchesAccept(file, ACCEPT[kind])) continue;
    if (file.size > SIGNAL_MEDIA_MAX_BYTES) {
      tooLarge = true;
      continue;
    }
    if (accepted.length >= room) continue;
    accepted.push(file);
  }
  return {
    files: accepted.length === 0 ? existing : [...existing, ...accepted],
    tooLarge,
  };
}

/** First dropped address that a signal can play. */
export function videoUrlFromDropText(text: string): string | null {
  const lines = text
    .split(/\s+/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (signalVideoLinkProblem(line)) continue;
    if (!resolveSignalVideo(line)) continue;
    return line;
  }
  return null;
}
