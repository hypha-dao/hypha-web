import {
  isBuiltinSpaceContextSectionKey,
  isSpaceContextSectionKey,
  SPACE_CONTEXT_SECTION_KEYS,
  SPACE_CONTEXT_SECTION_TITLE_MAX,
  type BuiltinSpaceContextSectionKey,
  type SpaceContextPendingChange,
  type SpaceContextSectionKey,
} from './constants';

const HEADING_RE = /^(#{1,6})\s+(.+)$/;

export function firstMarkdownParagraph(source: string): string {
  const trimmed = source.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return '';
  const chunks = trimmed.split(/\n\s*\n/).map((part) => part.trim());
  for (const chunk of chunks) {
    if (HEADING_RE.test(chunk)) continue;
    const list = chunk.match(/^[-*]\s+(.+)/);
    if (list?.[1]) return list[1].trim();
    return chunk.replace(/\n/g, ' ').trim();
  }
  return trimmed.replace(/\n/g, ' ').trim();
}

export function stripMarkdownToPlain(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#>-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ADD_SECTION_PREFIX = 'Add section: ';
const REMOVE_SECTION_PREFIX = 'Remove section: ';

/** Hidden key so resubmit can restore member-added sections, not only headings. */
function sectionKeyMarker(key: SpaceContextSectionKey): string {
  return `<!-- hypha-context-section:${key} -->`;
}

export function buildProposalMarkdown(
  sections: Array<{
    key: SpaceContextSectionKey;
    title: string;
    markdown: string;
    change?: SpaceContextPendingChange | null;
  }>,
): string {
  return sections
    .map((section) => {
      const marker = sectionKeyMarker(section.key);
      if (section.change === 'remove') {
        return `${marker}\n## ${REMOVE_SECTION_PREFIX}${section.title}\n\n_When this proposal passes, ${section.title} is removed from the Space Context._`;
      }
      const body = section.markdown.trim() || '_No draft yet._';
      const heading =
        section.change === 'add'
          ? `${ADD_SECTION_PREFIX}${section.title}`
          : section.title;
      return `${marker}\n## ${heading}\n\n${body}`;
    })
    .join('\n\n');
}

/** One line, no Markdown heading marks, bounded length. Empty when unusable. */
export function normalizeSectionTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .slice(0, SPACE_CONTEXT_SECTION_TITLE_MAX)
    .trim();
}

/** Built-in heading; member-added sections carry their own title on the record. */
export function headingForSectionKey(key: SpaceContextSectionKey): string {
  if (!isBuiltinSpaceContextSectionKey(key)) return 'Section';
  switch (key) {
    case 'mission':
      return 'Mission';
    case 'vision':
      return 'Vision';
    case 'strategy':
      return 'Strategy';
    case 'objectives':
      return 'Short-term goals';
    case 'key_repositories':
      return 'Key repositories';
    case 'tools':
      return 'Tools we use';
    case 'how_we_decide':
      return 'How we decide what we work on';
  }
}

/**
 * UI title for a Compass card. Built-in sections whose stored title is still
 * the canonical English heading (or empty) are translated; custom titles and
 * member-added sections keep the text members wrote.
 */
export function displaySpaceContextSectionTitle(
  section: { sectionKey: SpaceContextSectionKey; title: string },
  translateBuiltin: (key: BuiltinSpaceContextSectionKey) => string,
): string {
  const stored = section.title.trim();
  if (!isBuiltinSpaceContextSectionKey(section.sectionKey)) {
    return stored || headingForSectionKey(section.sectionKey);
  }
  const canonical = headingForSectionKey(section.sectionKey);
  if (!stored || stored === canonical) {
    return translateBuiltin(section.sectionKey);
  }
  return stored;
}

/** Drop a leading ATX heading that repeats the section card title. */
export function stripMatchingLeadingHeading(
  source: string,
  title: string,
): string {
  const normalizedTitle = title.trim().toLowerCase();
  if (!normalizedTitle) return source;
  const trimmed = source.replace(/\r\n/g, '\n').replace(/^\s+/, '');
  const match = trimmed.match(/^(#{1,6})\s+(.+?)(?:\n+|$)/);
  if (!match?.[2]) return source;
  const heading = match[2].trim().replace(/\s+#+$/, '');
  if (heading.toLowerCase() !== normalizedTitle) return source;
  return trimmed.slice(match[0].length).replace(/^\s+/, '');
}

const BLOCK_START =
  /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|~~~|(?:[-*_]\s*){3,}$)/;

/**
 * Split a section body into its opening prose paragraph and the remainder.
 * Lists, tables, quotes and code are never promoted to the lead.
 */
export function splitLeadParagraph(source: string): {
  lead: string;
  rest: string;
} {
  const trimmed = source.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return { lead: '', rest: '' };
  const lines = trimmed.split('\n');
  let end = 0;
  while (end < lines.length) {
    const line = (lines[end] ?? '').trim();
    if (!line || BLOCK_START.test(line)) break;
    end += 1;
  }
  if (end === 0) return { lead: '', rest: trimmed };
  return {
    lead: lines
      .slice(0, end)
      .map((line) => line.trim())
      .join(' '),
    rest: lines.slice(end).join('\n').trim(),
  };
}

/** Headings earlier proposals used before a section was renamed. */
const LEGACY_SECTION_HEADINGS: Record<string, SpaceContextSectionKey> = {
  objectives: 'objectives',
};

/** Reverse of `buildProposalMarkdown` headings — used when resubmitting a Context proposal. */
export function sectionKeysFromProposalMarkdown(
  markdown: string,
): SpaceContextSectionKey[] {
  const titles = new Map<string, SpaceContextSectionKey>([
    ...Object.entries(LEGACY_SECTION_HEADINGS),
    ...SPACE_CONTEXT_SECTION_KEYS.map(
      (key) => [headingForSectionKey(key).toLowerCase(), key] as const,
    ),
  ]);
  const found: SpaceContextSectionKey[] = [];
  const seen = new Set<SpaceContextSectionKey>();
  let openFence: string | null = null;
  const push = (key: SpaceContextSectionKey | undefined) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    found.push(key);
  };
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const trimmed = line.trim();
    const fence = /^(?<marker>`{3,}|~{3,})/.exec(trimmed)?.groups?.marker;
    if (fence) {
      if (!openFence) openFence = fence;
      else if (
        fence[0] === openFence[0] &&
        fence.length >= openFence.length &&
        trimmed === fence
      ) {
        openFence = null;
      }
      continue;
    }
    if (openFence) continue;
    const embedded = /<!--\s*hypha-context-section:([a-z0-9_-]+)\s*-->/i.exec(
      trimmed,
    );
    if (embedded?.[1] && isSpaceContextSectionKey(embedded[1])) {
      push(embedded[1]);
      continue;
    }
    const match = trimmed.match(/^##\s+(.+)$/);
    if (!match?.[1]) continue;
    const heading = match[1]
      .trim()
      .replace(
        new RegExp(`^(${ADD_SECTION_PREFIX}|${REMOVE_SECTION_PREFIX})`),
        '',
      );
    push(titles.get(heading.toLowerCase()));
  }
  return found;
}
