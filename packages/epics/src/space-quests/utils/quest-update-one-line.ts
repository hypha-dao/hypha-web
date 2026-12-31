/**
 * A quest update as one line of plain text, for a place too small for its
 * Markdown, such as the quest card. It reads the text by the rules the update
 * card renders with, so the line holds the characters a reader sees there,
 * without the marks around them. Code keeps its characters as typed.
 */

/** A card shows two lines. Nothing past this many characters can be seen. */
const SOURCE_LIMIT = 1000;

const ESCAPABLE = /[!-/:-@[-`{-~]/;
const PUNCTUATION = /[\p{P}\p{S}]/u;

const NAMED_ENTITY: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
const ENTITY =
  /^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]*));/;

type TextPiece = { kind: 'text'; value: string };
type MarkPiece = {
  kind: 'mark';
  char: '*' | '_';
  /** How many of the run are still unmatched: these stay as typed. */
  length: number;
  original: number;
  canOpen: boolean;
  canClose: boolean;
  active: boolean;
};
type Piece = TextPiece | MarkPiece;

function isSpace(char: string | undefined): boolean {
  return char === undefined || /\s/.test(char);
}

function isPunctuation(char: string | undefined): boolean {
  return char !== undefined && PUNCTUATION.test(char);
}

function runLength(source: string, index: number, char: string): number {
  let length = 0;
  while (source[index + length] === char) length += 1;
  return length;
}

/** The start of the backtick run that closes a span of `length`, or -1. */
function closingBackticks(
  source: string,
  from: number,
  length: number,
): number {
  let i = from;
  while (i < source.length) {
    if (source[i] !== '`') {
      i += 1;
      continue;
    }
    const run = runLength(source, i, '`');
    if (run === length) return i;
    i += run;
  }
  return -1;
}

function codeSpanText(raw: string): string {
  const text = raw.replace(/\n/g, ' ');
  const padded =
    text.length > 1 &&
    text.startsWith(' ') &&
    text.endsWith(' ') &&
    text.trim() !== '';
  return padded ? text.slice(1, -1) : text;
}

/** `[label](destination)` that starts at the `[` in `open`. */
function readLink(
  source: string,
  open: number,
): { label: string; destination: string; end: number } | null {
  let depth = 0;
  let close = -1;
  for (let i = open; i < source.length; i += 1) {
    const char = source[i];
    if (char === '\\') {
      i += 1;
    } else if (char === '[') {
      depth += 1;
    } else if (char === ']') {
      depth -= 1;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close === -1 || source[close + 1] !== '(') return null;
  let parens = 0;
  for (let i = close + 1; i < source.length; i += 1) {
    const char = source[i];
    if (char === '\n') return null;
    if (char === '\\') {
      i += 1;
    } else if (char === '(') {
      parens += 1;
    } else if (char === ')') {
      parens -= 1;
      if (parens === 0) {
        return {
          label: source.slice(open + 1, close),
          destination: source.slice(close + 2, i).trim(),
          end: i + 1,
        };
      }
    }
  }
  return null;
}

function decodeEntity(source: string, index: number) {
  const match = ENTITY.exec(source.slice(index, index + 40));
  if (!match) return null;
  const length = match[0].length;
  const name = match[3];
  if (name !== undefined) {
    const value = NAMED_ENTITY[name];
    return value === undefined ? null : { value, length };
  }
  const code =
    match[1] !== undefined
      ? Number.parseInt(match[1], 10)
      : Number.parseInt(match[2] ?? '', 16);
  if (
    !Number.isInteger(code) ||
    code === 0 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return null;
  }
  return { value: String.fromCodePoint(code), length };
}

/**
 * Pairs the `*` and `_` runs that Markdown reads as emphasis and takes the
 * paired marks out. A run that opens or closes nothing keeps its characters:
 * the underscores of `snake_case_name`, or the stars of `2 * 3 * 4`.
 */
function pairEmphasis(pieces: readonly Piece[]): void {
  const marks = pieces.filter(
    (piece): piece is MarkPiece => piece.kind === 'mark',
  );
  marks.forEach((closer, closerIndex) => {
    if (!closer.canClose) return;
    while (closer.length > 0) {
      let openerIndex = closerIndex - 1;
      for (; openerIndex >= 0; openerIndex -= 1) {
        const opener = marks[openerIndex]!;
        if (!opener.active || !opener.canOpen || opener.length === 0) continue;
        if (opener.char !== closer.char) continue;
        const eitherDoesBoth = opener.canClose || closer.canOpen;
        const sum = opener.original + closer.original;
        if (
          eitherDoesBoth &&
          sum % 3 === 0 &&
          (opener.original % 3 !== 0 || closer.original % 3 !== 0)
        ) {
          continue;
        }
        break;
      }
      if (openerIndex < 0) return;
      const opener = marks[openerIndex]!;
      const used = opener.length >= 2 && closer.length >= 2 ? 2 : 1;
      opener.length -= used;
      closer.length -= used;
      for (let between = openerIndex + 1; between < closerIndex; between += 1) {
        marks[between]!.active = false;
      }
    }
  });
}

/** The readable characters of one block: a paragraph, a heading, a list item. */
function inlineText(source: string): string {
  const pieces: Piece[] = [];
  const text = (value: string) => {
    const last = pieces[pieces.length - 1];
    if (last?.kind === 'text') last.value += value;
    else pieces.push({ kind: 'text', value });
  };

  let i = 0;
  while (i < source.length) {
    const char = source[i]!;
    const next = source[i + 1];

    if (char === '\\' && next !== undefined) {
      if (next === '\n') {
        text(' ');
        i += 2;
        continue;
      }
      if (ESCAPABLE.test(next)) {
        text(next);
        i += 2;
        continue;
      }
    }

    if (char === '`') {
      const length = runLength(source, i, '`');
      const close = closingBackticks(source, i + length, length);
      if (close === -1) {
        text(source.slice(i, i + length));
        i += length;
      } else {
        text(codeSpanText(source.slice(i + length, close)));
        i = close + length;
      }
      continue;
    }

    if (char === '[' || (char === '!' && next === '[')) {
      const image = char === '!';
      const link = readLink(source, image ? i + 1 : i);
      if (link) {
        const label = inlineText(link.label);
        text(image ? label || link.destination : label);
        i = link.end;
        continue;
      }
    }

    if (char === '&') {
      const entity = decodeEntity(source, i);
      if (entity) {
        text(entity.value);
        i += entity.length;
        continue;
      }
    }

    if (char === '*' || char === '_') {
      const length = runLength(source, i, char);
      const before = source[i - 1];
      const after = source[i + length];
      const leftFlanking =
        !isSpace(after) &&
        (!isPunctuation(after) || isSpace(before) || isPunctuation(before));
      const rightFlanking =
        !isSpace(before) &&
        (!isPunctuation(before) || isSpace(after) || isPunctuation(after));
      pieces.push({
        kind: 'mark',
        char,
        length,
        original: length,
        // An underscore inside a word is a character, not a mark.
        canOpen:
          char === '*'
            ? leftFlanking
            : leftFlanking && (!rightFlanking || isPunctuation(before)),
        canClose:
          char === '*'
            ? rightFlanking
            : rightFlanking && (!leftFlanking || isPunctuation(after)),
        active: true,
      });
      i += length;
      continue;
    }

    text(char === '\n' ? ' ' : char);
    i += 1;
  }

  pairEmphasis(pieces);
  return pieces
    .map((piece) =>
      piece.kind === 'text' ? piece.value : piece.char.repeat(piece.length),
    )
    .join('');
}

type Fence = { char: string; length: number };

/** A fence opens with three or more backticks or tildes, alone or with a language. */
function openingFence(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const run = match[1]!;
  // Backticks after the run make it a code span in a sentence, not a fence.
  if (run.startsWith('`') && match[2]!.includes('`')) return null;
  return { char: run[0]!, length: run.length };
}

function closesFence(line: string, fence: Fence): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  return (
    !!match && match[1]![0] === fence.char && match[1]!.length >= fence.length
  );
}

const QUOTE_MARKS = /^[ \t]*(?:>[ \t]?)+/;
const RULE = /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const SETEXT_UNDERLINE = /^[ \t]*=+[ \t]*$/;
const HEADING = /^[ \t]*#{1,6}(?:[ \t]+(.*))?$/;
const LIST_ITEM = /^[ \t]*(?:[-*+•]|\d{1,9}(?:\\?\.|\)))(?:[ \t]+(.*))?$/;

export function questUpdateOneLine(value: string | null | undefined): string {
  const lines = (value ?? '')
    .slice(0, SOURCE_LIMIT)
    .replace(/\r\n?/g, '\n')
    .split('\n');
  const parts: string[] = [];
  let block: string[] = [];
  let fence: Fence | null = null;
  const endBlock = () => {
    if (block.length > 0) parts.push(inlineText(block.join('\n')));
    block = [];
  };

  for (const raw of lines) {
    if (fence) {
      if (closesFence(raw, fence)) fence = null;
      else parts.push(raw);
      continue;
    }
    const line = raw.replace(QUOTE_MARKS, '');
    const opened = openingFence(line);
    if (opened) {
      endBlock();
      fence = opened;
      continue;
    }
    if (!line.trim() || RULE.test(line)) {
      endBlock();
      continue;
    }
    if (block.length > 0 && SETEXT_UNDERLINE.test(line)) {
      endBlock();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      endBlock();
      block = [(heading[1] ?? '').replace(/[ \t]+#+[ \t]*$/, '')];
      endBlock();
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      endBlock();
      block = [item[1] ?? ''];
      continue;
    }
    block.push(line.trim());
  }
  endBlock();

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}
