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

function escapeHtmlInProseLine(line: string): string {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] === '`') {
      const end = line.indexOf('`', i + 1);
      if (end === -1) return out + line.slice(i);
      out += line.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    const ch = line[i]!;
    if (ch === '{') out += '&#123;';
    else if (ch === '}') out += '&#125;';
    else if (ch === '<') out += '&lt;';
    else out += ch;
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
