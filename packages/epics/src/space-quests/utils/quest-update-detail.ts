import type { QuestUpdateChange } from '@hypha-platform/core/client';
import { questRichTextPlain } from './quest-rich-text-read';

export type QuestUpdateListRow =
  | { kind: 'added'; text: string; label?: string }
  | { kind: 'removed'; text: string; label?: string }
  | { kind: 'changed'; before: string; after: string; label?: string };

export type QuestUpdateDetailEntry =
  | { kind: 'text'; label: string; before: string; after: string }
  | { kind: 'short'; label: string; before: string; after: string }
  | { kind: 'list'; label: string; rows: QuestUpdateListRow[] };

const TEXT_FIELDS = new Set([
  'goal',
  'scope',
  'successCriteria',
  'description',
]);

const FIELD_LABELS: Record<string, string> = {
  name: 'Title',
  goal: 'Goal',
  scope: 'Scope',
  successCriteria: 'Success criteria',
  targetDate: 'Target date',
  lead: 'Lead',
  members: 'Participants',
  rewards: 'Reward',
  milestones: 'Milestones',
  deliverables: 'Deliverables',
  description: 'Description',
  status: 'Status',
  dueDate: 'Due date',
  owner: 'Owner',
};

const BULLET_LINE = /^\s*(?:[-*•]|\d+[.)])\s+(.+)$/;

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

/** Undo TipTap escapes so the reader sees the typed characters. */
export function questUpdateDisplayText(
  value: string | null | undefined,
): string {
  const raw = value?.trim() ? value : '';
  // Keep this unescape local (same CommonMark set as
  // unescapeMarkdownPunctuation). Chaining the shared helper into &amp; → &
  // trips CodeQL’s double-unescape check.
  return raw
    .replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * A character the text does not use. A stand-in built from it cannot be
 * mistaken for something the author wrote.
 */
function unusedCharacter(source: string): string | null {
  for (let code = 0xe000; code <= 0xf8ff; code += 1) {
    const character = String.fromCharCode(code);
    if (!source.includes(character)) return character;
  }
  return null;
}

function backtickRun(line: string, index: number): number {
  let length = 0;
  while (line[index + length] === '`') length += 1;
  return length;
}

/**
 * Hands each inline code span of a line to `keep` and puts its answer in the
 * span's place. A span ends at the next run of as many backticks as opened it.
 */
function replaceCodeSpans(
  line: string,
  keep: (code: string) => string,
): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\') {
      out += line.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (line[i] !== '`') {
      out += line[i];
      i += 1;
      continue;
    }
    const length = backtickRun(line, i);
    let close = -1;
    for (let j = i + length; j < line.length; ) {
      const run = backtickRun(line, j);
      if (run === length) {
        close = j;
        break;
      }
      j += run || 1;
    }
    if (close === -1) {
      out += line.slice(i, i + length);
      i += length;
      continue;
    }
    out += keep(line.slice(i + length, close));
    i = close + length;
  }
  return out;
}

/**
 * Takes the code out of an update: fenced blocks first, then inline spans.
 * `keep` gets the code without its delimiters and returns what stands in.
 * A fence is three or more backticks or tildes. The same character, at least
 * as many times, closes it. A fence that is never closed runs to the end.
 */
function replaceCode(source: string, keep: (code: string) => string): string {
  const out: string[] = [];
  let fence: { character: string; length: number; lines: string[] } | null =
    null;
  for (const line of source.split('\n')) {
    if (fence) {
      const closing = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
      if (closing?.[0] === fence.character && closing.length >= fence.length) {
        out.push(keep(fence.lines.join('\n')));
        fence = null;
      } else {
        fence.lines.push(line);
      }
      continue;
    }
    // Backticks after the opening run make it inline code in a sentence.
    const opening = /^[ \t]*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(line);
    const run = opening?.[1] ?? opening?.[2];
    if (run) {
      fence = { character: run[0] ?? '', length: run.length, lines: [] };
      continue;
    }
    out.push(replaceCodeSpans(line, keep));
  }
  if (fence) out.push(keep(fence.lines.join('\n')));
  return out.join('\n');
}

const PUNCTUATION = /[\p{P}\p{S}]/u;

function isSpace(character: string | undefined): boolean {
  return character === undefined || /\s/.test(character);
}

function isPunctuation(character: string | undefined): boolean {
  return character !== undefined && PUNCTUATION.test(character);
}

/**
 * Takes out the underscores that mark emphasis: `_italic_` reads "italic".
 * An underscore inside a word (`snake_case`), a doubled one and an escaped one
 * stay. A pair is looked for on one line only.
 */
function removeUnderscoreEmphasis(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const marks = new Set<number>();
      const open: number[] = [];
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === '\\') {
          i += 1;
          continue;
        }
        if (line[i] !== '_') continue;
        const before = line[i - 1];
        const after = line[i + 1];
        if (before === '_' || after === '_') continue;
        // Markdown's rule: a mark opens next to the start of a word and
        // closes next to its end, and does neither between two letters.
        const atStart =
          !isSpace(after) &&
          (!isPunctuation(after) || isSpace(before) || isPunctuation(before));
        const atEnd =
          !isSpace(before) &&
          (!isPunctuation(before) || isSpace(after) || isPunctuation(after));
        const opener = open[open.length - 1];
        if (
          opener !== undefined &&
          atEnd &&
          (!atStart || isPunctuation(after))
        ) {
          open.pop();
          marks.add(opener).add(i);
        } else if (atStart && (!atEnd || isPunctuation(before))) {
          open.push(i);
        }
      }
      if (marks.size === 0) return line;
      let out = '';
      for (let i = 0; i < line.length; i += 1) {
        if (!marks.has(i)) out += line[i];
      }
      return out;
    })
    .join('\n');
}

/**
 * Doubles a backslash that escapes nothing, so the flattening keeps it: only
 * a backslash before Markdown punctuation is an escape. `\[QA\]` still
 * reads "[QA]", and `C:\new\path` stays as typed.
 */
function keepLiteralBackslashes(text: string): string {
  return text.replace(/\\([\s\S]?)/g, (escape, next: string) =>
    /^[!-/:-@[-`{-~]$/.test(next) ? escape : `\\\\${next}`,
  );
}

/**
 * An update as one line of plain text, for a place too small for its Markdown:
 * the characters a reader sees, without the marks around them. Code keeps its
 * characters as typed.
 */
export function questUpdateOneLine(value: string | null | undefined): string {
  const source = (value ?? '').replace(/\r\n/g, '\n');
  const mark = unusedCharacter(source);
  const codes: string[] = [];
  const withoutCode = mark
    ? replaceCode(source, (code) => `${mark}${codes.push(code) - 1}${mark}`)
    : source;
  const flattened = questRichTextPlain(
    removeUnderscoreEmphasis(
      keepLiteralBackslashes(withoutCode.replace(/^[ \t]*>[ \t]?/gm, '')),
    ),
  );
  // Every second piece between two marks is the number of a code text.
  const line = mark
    ? flattened
        .split(mark)
        .map((piece, index) =>
          index % 2 === 1 ? codes[Number(piece)] ?? '' : piece,
        )
        .join('')
    : flattened;
  return line.replace(/\s+/g, ' ').trim();
}

function bulletItems(text: string): string[] {
  return text
    .split('\n')
    .map((line) => BULLET_LINE.exec(line)?.[1]?.trim() ?? '')
    .filter(Boolean);
}

type TextSection = { label: string; items: string[] };

function textSections(text: string): TextSection[] {
  const sections: TextSection[] = [];
  let current: TextSection = { label: '', items: [] };
  const push = () => {
    if (current.label || current.items.length > 0) sections.push(current);
  };
  for (const line of text.split('\n')) {
    const bullet = BULLET_LINE.exec(line);
    if (bullet?.[1]) {
      current.items.push(bullet[1].trim());
      continue;
    }
    const heading = line.trim().replace(/:$/, '');
    if (!heading) continue;
    push();
    current = { label: heading, items: [] };
  }
  push();
  return sections;
}

function diffRows(
  before: readonly string[],
  after: readonly string[],
  label?: string,
): QuestUpdateListRow[] {
  const n = before.length;
  const m = after.length;
  const scores: number[][] = Array.from({ length: n + 1 }, () =>
    Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      scores[i]![j] =
        before[i] === after[j]
          ? (scores[i + 1]?.[j + 1] ?? 0) + 1
          : Math.max(scores[i + 1]?.[j] ?? 0, scores[i]?.[j + 1] ?? 0);
    }
  }

  const ops: Array<{ op: 'keep' | 'del' | 'ins'; text: string }> = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ op: 'keep', text: before[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((scores[i + 1]?.[j] ?? 0) >= (scores[i]?.[j + 1] ?? 0)) {
      ops.push({ op: 'del', text: before[i] ?? '' });
      i += 1;
    } else {
      ops.push({ op: 'ins', text: after[j] ?? '' });
      j += 1;
    }
  }
  while (i < n) ops.push({ op: 'del', text: before[i++] ?? '' });
  while (j < m) ops.push({ op: 'ins', text: after[j++] ?? '' });

  const rows: QuestUpdateListRow[] = [];
  for (let index = 0; index < ops.length; index += 1) {
    const op = ops[index];
    const next = ops[index + 1];
    if (!op || op.op === 'keep') continue;
    if (op.op === 'del' && next?.op === 'ins') {
      rows.push({
        kind: 'changed',
        before: op.text,
        after: next.text,
        ...(label ? { label } : {}),
      });
      index += 1;
      continue;
    }
    if (op.op === 'ins' && next?.op === 'del') {
      rows.push({
        kind: 'changed',
        before: next.text,
        after: op.text,
        ...(label ? { label } : {}),
      });
      index += 1;
      continue;
    }
    rows.push(
      op.op === 'del'
        ? { kind: 'removed', text: op.text, ...(label ? { label } : {}) }
        : { kind: 'added', text: op.text, ...(label ? { label } : {}) },
    );
  }
  return rows;
}

function listDiff(before: string, after: string): QuestUpdateListRow[] | null {
  const left = textSections(before);
  const right = textSections(after);
  const leftCount = left.reduce(
    (sum, section) => sum + section.items.length,
    0,
  );
  const rightCount = right.reduce(
    (sum, section) => sum + section.items.length,
    0,
  );
  if (leftCount + rightCount === 0) return null;
  if (
    leftCount + rightCount === 1 &&
    bulletItems(before).length + bulletItems(after).length === 0
  ) {
    return null;
  }

  const labels = [
    ...new Set([
      ...left.map((section) => section.label),
      ...right.map((section) => section.label),
    ]),
  ];
  if (labels.length === 1 && labels[0] === '') {
    return diffRows(left[0]?.items ?? [], right[0]?.items ?? []);
  }
  return labels.flatMap((label) =>
    diffRows(
      left
        .filter((section) => section.label === label)
        .flatMap((section) => section.items),
      right
        .filter((section) => section.label === label)
        .flatMap((section) => section.items),
      label || undefined,
    ),
  );
}

function textOrListEntry(
  label: string,
  before: string,
  after: string,
): QuestUpdateDetailEntry | null {
  if (before === after) return null;
  const rows = listDiff(before, after);
  if (rows && rows.length > 0) return { kind: 'list', label, rows };
  if (rows && bulletItems(before).length + bulletItems(after).length > 0) {
    return null;
  }
  return { kind: 'text', label, before, after };
}

export function questUpdateDetailEntries(
  change: QuestUpdateChange | null | undefined,
): QuestUpdateDetailEntry[] {
  if (!change) return [];
  if (change.items && change.items.length > 0) {
    const rows: QuestUpdateListRow[] = [];
    const entries: QuestUpdateDetailEntry[] = [];
    for (const item of change.items) {
      const before = questUpdateDisplayText(item.before);
      const after = questUpdateDisplayText(item.after);
      if (item.format === 'text' || TEXT_FIELDS.has(item.label)) {
        const entry = textOrListEntry(item.label, before, after);
        if (entry) entries.push(entry);
        continue;
      }
      if (item.action === 'added') {
        const text = after || item.label;
        if (text) rows.push({ kind: 'added', text, label: item.label });
        continue;
      }
      if (item.action === 'removed') {
        const text = before || item.label;
        if (text) rows.push({ kind: 'removed', text, label: item.label });
        continue;
      }
      if (before === after) continue;
      entries.push({
        kind: 'short',
        label: item.label,
        before: before || 'none',
        after: after || 'none',
      });
    }
    if (rows.length > 0) {
      entries.unshift({
        kind: 'list',
        label: fieldLabel(change.field),
        rows,
      });
    }
    return entries;
  }

  const before = questUpdateDisplayText(change.before);
  const after = questUpdateDisplayText(change.after);
  if (!before && !after) return [];
  if (before === after) return [];
  const label = fieldLabel(change.field);
  if (change.format === 'text' || TEXT_FIELDS.has(change.field)) {
    const entry = textOrListEntry(label, before, after);
    return entry ? [entry] : [];
  }
  return [
    {
      kind: 'short',
      label,
      before: before || 'none',
      after: after || 'none',
    },
  ];
}

export function questUpdateDetailIsLong(
  entries: readonly QuestUpdateDetailEntry[],
): boolean {
  const text = entries
    .map((entry) => {
      if (entry.kind === 'list') {
        return entry.rows
          .map((row) =>
            row.kind === 'changed' ? `${row.before} ${row.after}` : row.text,
          )
          .join('\n');
      }
      if (entry.kind === 'short') return `${entry.before} ${entry.after}`;
      return `${entry.before}\n${entry.after}`;
    })
    .join('\n');
  return text.length > 240 || text.split('\n').length > 8;
}
