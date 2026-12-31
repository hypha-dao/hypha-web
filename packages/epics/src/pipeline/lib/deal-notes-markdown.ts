import { prepareSignalDescriptionMarkdown } from '../../coherence/utils/signal-description-markdown';

/**
 * Neutralise `{...}` / JSX / HTML so deal notes never compile as MDX.
 * Leaves fenced, indented, and inline code unchanged. Markdown emphasis and
 * links stay as markdown.
 */
export function escapeHtmlOutsideCode(source: string): string {
  const raw = source.replace(/\r\n/g, '\n');
  if (!raw) return '';
  let inFence = false;
  return raw
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence || /^(?: {4}|\t)/.test(line)) return line;
      return escapeHtmlInProseLine(line);
    })
    .join('\n');
}

const PROSE_ENTITY: Record<string, string> = {
  '{': '&#123;',
  '}': '&#125;',
  '<': '&lt;',
};

function backtickRunLength(line: string, index: number): number {
  let length = 0;
  while (line[index + length] === '`') length += 1;
  return length;
}

/**
 * Where the code span opened by a run of `length` backticks ends: after the
 * next run of the same length. -1 when the line has none.
 */
function codeSpanEnd(line: string, start: number, length: number): number {
  let i = start + length;
  while (i < line.length) {
    if (line[i] !== '`') {
      i += 1;
      continue;
    }
    const run = backtickRunLength(line, i);
    if (run === length) return i + run;
    i += run;
  }
  return -1;
}

function escapeHtmlInProseLine(line: string): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '`') {
      const end = codeSpanEnd(line, i, backtickRunLength(line, i));
      if (end === -1) return out + line.slice(i);
      out += line.slice(i, end);
      i = end;
      continue;
    }
    // A backslash already makes the next character literal. Keeping it in
    // front of an entity would show the entity itself, and an escaped
    // backtick opens no code span.
    if (ch === '\\' && i + 1 < line.length) {
      const next = line[i + 1]!;
      out += PROSE_ENTITY[next] ?? ch + next;
      i += 2;
      continue;
    }
    out += PROSE_ENTITY[ch] ?? ch;
    i += 1;
  }
  return out;
}

export function prepareDealNotesMarkdown(source: string): string {
  return escapeHtmlOutsideCode(prepareSignalDescriptionMarkdown(source));
}

/** Deal notes only: http(s) links. Everything else is dropped. */
export function dealNoteUrlTransform(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}
