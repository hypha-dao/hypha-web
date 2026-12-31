/**
 * Matrix intentional mentions (MSC3952): `content.m.mentions.user_ids`.
 * @see https://spec.matrix.org/latest/client-server-api/#intentional-mentions
 */

/** Wire field on `m.room.message` content. */
export const MATRIX_MENTIONS_FIELD = 'm.mentions' as const;

/**
 * Match `@localpart:homeserver` Matrix IDs in plaintext (`body`, composer).
 * Export for UI mention pills (must not truncate at the first `:` inside localpart).
 *
 * The homeserver segment may itself contain `:` (bridged / Privy-style locals). The
 * capture can still greedily absorb a **sentence punctuation** colon after the server
 * (e.g. `@alice:matrix.org: hello`) — normalize with {@link normalizePlainTextMxidCapture}.
 *
 * Clone with `new RegExp(MATRIX_MXID_IN_PLAIN_TEXT.source, 'g')` before `.exec` loops.
 */
export const MATRIX_MXID_IN_PLAIN_TEXT =
  /@([A-Za-z0-9._=\-/]+:[A-Za-z0-9.\-:\[\]]+(?::\d+)?)/g;

/**
 * Strip a trailing `:` wrongly included in the regex capture when it is **sentence
 * punctuation** before whitespace or clause punctuation — not part of the MXID (e.g.
 * bridged locals or `:port`).
 */
export function normalizePlainTextMxidCaptureFromMatch(
  mid: string,
  plain: string,
  matchStart: number,
  /** Full `@…` match length from `MATRIX_MXID_IN_PLAIN_TEXT.exec` (`m[0].length`). */
  matchLen: number,
): string {
  const after = plain.slice(matchStart + matchLen);
  const punctuationBoundary =
    after.length === 0 || /^\s/.test(after) || /^[.,!?;]/.test(after);
  if (!punctuationBoundary) return mid;

  let out = mid;
  if (out.endsWith(':')) {
    /** `:8448` ends the MXID; do not strip (also covers `@hs:8448:` + sentence `:`). */
    out = out.slice(0, -1);
  }

  // Sentence-ending `.` can be captured as part of the homeserver segment (`.` is valid there).
  while (out.endsWith('.')) {
    const next = out.slice(0, -1);
    if (!next.includes(':')) break;
    if (!isLikelyMatrixUserId(`@${next}`)) break;
    out = next;
  }

  return out;
}

export function isLikelyMatrixUserId(id: string): boolean {
  /** Whole-string MXID only — reject `@alice:matrix.org trailing junk`. */
  return /^@[^\s:]+:[^\s]+$/.test(id.trim());
}

/**
 * Matrix rich-reply `body` often prefixes a `>`-quoted block; `extractMentionUserIdsFromPlainBody`
 * should scan the same visible line as the UI (mirrors `stripMatrixReplyFallback` in rich-reply).
 */
function bodyPlainForMentionExtraction(body: string): string {
  const normalized = body.replace(/\r\n/g, '\n');
  const idx = normalized.indexOf('\n\n');
  if (idx === -1) return body;
  const head = normalized.slice(0, idx);
  const headLines = head.split('\n');
  const isQuotedBlock = headLines.every(
    (line) => line.startsWith('>') || line.trim() === '',
  );
  if (!isQuotedBlock) return body;
  return normalized.slice(idx + 2).trimEnd();
}

/**
 * TipTap / CommonMark backslash escapes for punctuation (`\_`, `\*`, `\~`).
 * The composer writes bridged MXIDs this way because `_` is markdown italic.
 */
export function unescapeMarkdownPunctuation(text: string): string {
  if (!text) return '';
  return text.replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, '$1');
}

/**
 * Unwrap `<@user:server>` to `@user:server`. One left-to-right pass: a
 * `'<@'` with no `>` before whitespace is copied as-is and the scan resumes
 * at that stop, so a long `'<@<@<@...'` run is linear in the body length.
 */
function unwrapAngleBracketMentions(body: string): string {
  const n = body.length;
  if (!n) return body;
  let out = '';
  let i = 0;
  while (i < n) {
    if (
      body.charCodeAt(i) === 60 /* < */ &&
      body.charCodeAt(i + 1) === 64 /* @ */
    ) {
      let j = i + 2;
      while (j < n) {
        const c = body.charCodeAt(j);
        if (c === 62 /* > */) break;
        // ASCII whitespace (`\s` without Unicode spaces): MXID tokens stop here.
        if (
          c === 32 ||
          c === 9 ||
          c === 10 ||
          c === 13 ||
          c === 12 ||
          c === 11
        ) {
          break;
        }
        j += 1;
      }
      if (j < n && body.charCodeAt(j) === 62 && j > i + 2) {
        out += body.slice(i + 1, j);
        i = j + 1;
        continue;
      }
      out += body.slice(i, j);
      i = j;
      continue;
    }
    out += body[i];
    i += 1;
  }
  return out;
}

/**
 * Body as mention scanners see it: `<@user:server>` unwraps and editor
 * backslash escapes undone, so `@prod\_privy\_did\_privy_x:hs` is an id.
 */
export function normalizeMentionPlainBody(body: string): string {
  if (!body) return '';
  return unescapeMarkdownPunctuation(unwrapAngleBracketMentions(body));
}

export type PlainTextMatrixMentionSegment =
  | { kind: 'text'; value: string }
  | { kind: 'mxid'; full: string; raw: string };

function isMarkdownEscapePunctuation(code: number): boolean {
  switch (code) {
    case 33: // !
    case 35: // #
    case 40: // (
    case 41: // )
    case 42: // *
    case 43: // +
    case 45: // -
    case 46: // .
    case 62: // >
    case 91: // [
    case 92: // \
    case 93: // ]
    case 95: // _
    case 96: // `
    case 123: // {
    case 124: // |
    case 125: // }
    case 126: // ~
      return true;
    default:
      return false;
  }
}

function isAsciiWhitespace(code: number): boolean {
  return (
    code === 32 ||
    code === 9 ||
    code === 10 ||
    code === 13 ||
    code === 12 ||
    code === 11
  );
}

function isMxidLocalpartChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 95 ||
    code === 61 ||
    code === 45 ||
    code === 47
  );
}

function isMxidHomeserverChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 46 ||
    code === 45 ||
    code === 58 ||
    code === 91 ||
    code === 93
  );
}

function readEscapedCode(
  text: string,
  index: number,
): { code: number; next: number } | null {
  if (index >= text.length) return null;
  const code = text.charCodeAt(index);
  if (code === 92 && index + 1 < text.length) {
    const nextCode = text.charCodeAt(index + 1);
    if (isMarkdownEscapePunctuation(nextCode)) {
      return { code: nextCode, next: index + 2 };
    }
  }
  return { code, next: index + 1 };
}

function tryReadMxidAt(
  text: string,
  start: number,
): { full: string; end: number } | null {
  if (text.charCodeAt(start) !== 64 /* @ */) return null;
  let i = start + 1;
  let decoded = '@';
  let sawColon = false;
  while (i < text.length) {
    const read = readEscapedCode(text, i);
    if (!read) break;
    if (!sawColon) {
      if (read.code === 58 /* : */) {
        if (decoded.length === 1) return null;
        sawColon = true;
        decoded += ':';
        i = read.next;
        continue;
      }
      if (!isMxidLocalpartChar(read.code)) break;
      decoded += String.fromCharCode(read.code);
      i = read.next;
      continue;
    }
    if (!isMxidHomeserverChar(read.code)) break;
    decoded += String.fromCharCode(read.code);
    i = read.next;
  }
  if (!sawColon) return null;
  const mid = normalizePlainTextMxidCaptureFromMatch(
    decoded.slice(1),
    decoded,
    0,
    decoded.length,
  );
  const full = `@${mid}`;
  if (!isLikelyMatrixUserId(full)) return null;
  let end = i;
  while (end > start) {
    if (unescapeMarkdownPunctuation(text.slice(start, end)) === full) break;
    end -= 1;
  }
  if (end <= start) return null;
  return { full, end };
}

/**
 * Split plaintext into literal runs vs Matrix mention tokens. Only the token
 * itself is unescaped or unwrapped; every other byte stays as written.
 *
 * A `'<@'` with no closer is skipped as a run so a long `'<@<@<@...'` input
 * stays linear.
 */
export function splitPlainTextMatrixMentions(
  text: string,
): PlainTextMatrixMentionSegment[] {
  const n = text.length;
  if (!n) return [];
  const out: PlainTextMatrixMentionSegment[] = [];
  let i = 0;
  let textStart = 0;
  const flushText = (to: number) => {
    if (to > textStart) {
      out.push({ kind: 'text', value: text.slice(textStart, to) });
    }
  };
  while (i < n) {
    if (
      text.charCodeAt(i) === 60 /* < */ &&
      text.charCodeAt(i + 1) === 64 /* @ */
    ) {
      let j = i + 2;
      while (j < n) {
        const c = text.charCodeAt(j);
        if (c === 62 /* > */ || isAsciiWhitespace(c)) break;
        j += 1;
      }
      if (j < n && text.charCodeAt(j) === 62 && j > i + 2) {
        const inner = unescapeMarkdownPunctuation(text.slice(i + 1, j));
        const mxid = tryReadMxidAt(inner, 0);
        if (mxid && mxid.end === inner.length) {
          flushText(i);
          out.push({
            kind: 'mxid',
            full: mxid.full,
            raw: text.slice(i, j + 1),
          });
          i = j + 1;
          textStart = i;
          continue;
        }
      } else {
        // Unclosed `<@…`: try one MXID at the `@` so `<@alice:matrix.org hello`
        // still notifies, without retrying nested `'<@<@…'` (stays linear).
        const mxid = tryReadMxidAt(text, i + 1);
        if (mxid) {
          flushText(i + 1);
          out.push({
            kind: 'mxid',
            full: mxid.full,
            raw: text.slice(i + 1, mxid.end),
          });
          i = mxid.end;
          textStart = i;
          continue;
        }
        i = j;
        continue;
      }
    }
    const mxid = tryReadMxidAt(text, i);
    if (mxid) {
      flushText(i);
      out.push({
        kind: 'mxid',
        full: mxid.full,
        raw: text.slice(i, mxid.end),
      });
      i = mxid.end;
      textStart = i;
      continue;
    }
    i += 1;
  }
  flushText(n);
  return out;
}

/**
 * MXID from a `matrix.to` user permalink (`https://matrix.to/#/@user:server`
 * or the percent-encoded form). Null when the href is not a user pill.
 */
export function matrixUserIdFromMatrixToHref(
  href: string | null | undefined,
): string | null {
  const raw = href?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.hostname.toLowerCase() !== 'matrix.to') return null;
    const fragment = url.hash.replace(/^#\/?/, '').split(/[?#]/)[0] ?? '';
    if (!fragment) return null;
    const decoded = decodeURIComponent(fragment).trim();
    // User permalinks are `@user:server`. Rooms (`!id:server`) and aliases
    // (`#alias:server`) must not become mention pills.
    if (!decoded.startsWith('@')) return null;
    return isLikelyMatrixUserId(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * Deduped `@user:homeserver` IDs found in plaintext (composer or Matrix body).
 */
export function extractMentionUserIdsFromPlainBody(plain: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const seg of splitPlainTextMatrixMentions(plain)) {
    if (seg.kind !== 'mxid' || seen.has(seg.full)) continue;
    seen.add(seg.full);
    out.push(seg.full);
  }
  return out;
}

/**
 * Replace `@user:homeserver` tokens in plaintext with human labels (TTS, copy, etc.).
 * Uses the same MXID scan as {@link extractMentionUserIdsFromPlainBody}.
 */
export function replacePlainTextMatrixMxidsWithLabels(
  plain: string,
  resolveLabel: (matrixUserId: string) => string,
): string {
  if (!plain) return plain;
  let out = '';
  for (const seg of splitPlainTextMatrixMentions(plain)) {
    if (seg.kind === 'text') {
      out += seg.value;
      continue;
    }
    const label = resolveLabel(seg.full).trim();
    out += label && label !== seg.full ? label : seg.raw;
  }
  return out;
}

export function mentionsContentFromUserIds(
  userIds: string[],
): Record<string, { user_ids: string[] }> | undefined {
  const unique = [...new Set(userIds.filter(isLikelyMatrixUserId))];
  if (unique.length === 0) return undefined;
  return {
    [MATRIX_MENTIONS_FIELD]: {
      user_ids: unique,
    },
  };
}

/**
 * Adds `m.mentions` when `@mxid` tokens appear in the given plaintext segment.
 */
export function mergeMatrixMentionsFromPlain<T extends object>(
  content: T,
  plainForMentions: string,
): T {
  const extra = mentionsContentFromUserIds(
    extractMentionUserIdsFromPlainBody(plainForMentions),
  );
  if (!extra) return content;
  return { ...content, ...extra } as T;
}

export function mergeMatrixMentionsIntoContent<T extends object>(
  content: T,
  userIds: string[],
): T {
  const extra = mentionsContentFromUserIds(userIds);
  if (!extra) return content;
  return { ...content, ...extra } as T;
}

/**
 * Prefer explicit IDs from the composer; otherwise parse `@mxid` from plaintext.
 */
export function resolveMentionUserIdsForSend(
  plain: string,
  explicitUserIds?: string[],
): string[] {
  if (explicitUserIds?.length) {
    return [...new Set(explicitUserIds.filter(isLikelyMatrixUserId))];
  }
  return extractMentionUserIdsFromPlainBody(plain);
}

/**
 * True when a room message’s wire content @-mentions `userId`: MSC3952
 * `m.mentions.user_ids` **or** an MXID token in `body` (for clients that omit
 * `m.mentions` while the rendered text still contains `@user:server`).
 */
export function contentMentionsMatrixUser(
  content: unknown,
  userId: string,
): boolean {
  if (!content || typeof content !== 'object') return false;
  const c = content as Record<string, unknown>;
  const m = parseMentionUserIdsFromWireContent(c);
  if (m?.includes(userId)) return true;
  const body = c.body;
  if (typeof body !== 'string' || !body) return false;
  return extractMentionUserIdsFromPlainBody(
    bodyPlainForMentionExtraction(body),
  ).includes(userId);
}

/** Read `m.mentions.user_ids` from an `m.room.message` wire content object. */
export function parseMentionUserIdsFromWireContent(
  content: unknown,
): string[] | undefined {
  if (!content || typeof content !== 'object') return undefined;
  const raw = (content as Record<string, unknown>)['m.mentions'];
  if (!raw || typeof raw !== 'object') return undefined;
  const ids = (raw as { user_ids?: unknown }).user_ids;
  if (!Array.isArray(ids)) return undefined;
  const out = [
    ...new Set(
      ids.filter(
        (id): id is string =>
          typeof id === 'string' && isLikelyMatrixUserId(id),
      ),
    ),
  ];
  return out.length > 0 ? out : undefined;
}
