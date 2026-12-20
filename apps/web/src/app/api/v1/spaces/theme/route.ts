import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authorizeSpacePanelInteraction,
  connectionFor,
  findSpaceById,
} from '@hypha-platform/core/server';
import {
  fitBrandTheme,
  isBlockedIp,
  isPublicHttpsUrl,
  type SpaceTheme,
} from '@hypha-platform/core/space/theme';
import { parseBearerToken } from '@web/utils/parse-bearer-token';

export const maxDuration = 120;

const db = connectionFor({ actor: { kind: 'service', name: 'space-theme' } });

const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const schemaProposeTheme = z.object({
  spaceId: z.number().int().positive(),
  link: z.string().max(2000).optional(),
  note: z.string().max(8000).optional(),
  images: z
    .array(
      z.object({
        mediaType: z.string().max(40),
        dataBase64: z.string().max(2_000_000),
      }),
    )
    .max(4)
    .optional(),
  documents: z
    .array(
      z.object({
        name: z.string().max(200),
        mediaType: z.string().max(80),
        dataBase64: z.string().max(2_000_000),
      }),
    )
    .max(4)
    .optional(),
});

type ImagePart = { mediaType: string; dataBase64: string };

const PDF_TYPE = 'application/pdf';

function asHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/i.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/i.test(trimmed)) return `#${trimmed}`;
  return undefined;
}

/** OpenRouter / Gemini may return a string or an array of text parts. */
function completionText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (!part || typeof part !== 'object') return '';
      const text = (part as { text?: unknown }).text;
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join('\n');
}

function parseThemeJson(raw: unknown): SpaceTheme | null {
  const text = completionText(raw);
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      accent?: string;
      accentDeep?: string;
      paper?: string;
      ink?: string;
      button?: string;
      fontHeading?: string;
      fontBody?: string;
      card?: string;
      labelCase?: string;
      paperDark?: string;
      inkDark?: string;
      accentEnd?: string;
      selection?: string;
      selectionDark?: string;
      panel?: string;
      panelDark?: string;
      line?: string;
      lineDark?: string;
      muted?: string;
      mutedDark?: string;
      input?: string;
      inputDark?: string;
      raised?: string;
      raisedDark?: string;
      toggle?: string;
      toggleDark?: string;
    };
    const accent = asHexColor(parsed.accent);
    const accentDeep = asHexColor(parsed.accentDeep);
    const paper = asHexColor(parsed.paper);
    const ink = asHexColor(parsed.ink);
    // Empty model JSON must not become the Energy fallback palette.
    if (!accent && !accentDeep && !paper && !ink) return null;
    return fitBrandTheme({
      accent,
      accentDeep,
      paper,
      ink,
      button: parsed.button,
      fontHeading: parsed.fontHeading,
      fontBody: parsed.fontBody,
      card: parsed.card,
      labelCase: parsed.labelCase,
      paperDark: asHexColor(parsed.paperDark),
      inkDark: asHexColor(parsed.inkDark),
      accentEnd: asHexColor(parsed.accentEnd),
      selection: asHexColor(parsed.selection),
      selectionDark: asHexColor(parsed.selectionDark),
      panel: asHexColor(parsed.panel),
      panelDark: asHexColor(parsed.panelDark),
      line: asHexColor(parsed.line),
      lineDark: asHexColor(parsed.lineDark),
      muted: asHexColor(parsed.muted),
      mutedDark: asHexColor(parsed.mutedDark),
      input: asHexColor(parsed.input),
      inputDark: asHexColor(parsed.inputDark),
      raised: asHexColor(parsed.raised),
      raisedDark: asHexColor(parsed.raisedDark),
      toggle: asHexColor(parsed.toggle),
      toggleDark: asHexColor(parsed.toggleDark),
    });
  } catch {
    return null;
  }
}

const REFERENCE_BYTE_LIMIT = 1_500_000;
const REFERENCE_DEADLINE_MS = 8_000;
const AUTH_DEADLINE_MS = 20_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'HyphaAI/1.0 (+https://hypha.earth; space theme reader)';

function remainingMs(deadlineAt: number): number {
  return Math.max(0, deadlineAt - Date.now());
}

async function withDeadline<T>(
  work: Promise<T>,
  ms: number,
): Promise<{ ok: true; value: T } | { ok: false }> {
  if (ms <= 0) return { ok: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work.then((value) => ({ ok: true as const, value })),
      new Promise<{ ok: false }>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false }), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type ReferenceResult =
  | { kind: 'text'; text: string }
  | { kind: 'image'; image: ImagePart }
  | { kind: 'error'; code: string };

/** Accept a pasted host by filling in https when the scheme is missing. */
function normalizeThemeLink(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return trimmed;
  // host:port looks like a scheme to the check below — treat it as a host first.
  if (/^(?:\[[\da-fA-F:]+\]|[\w.-]+):\d{1,5}(?:[/?#].*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

async function pinnedAddress(
  host: string,
): Promise<
  | { status: 'ok'; address: string; family: 4 | 6 }
  | { status: 'blocked' }
  | { status: 'unresolved' }
> {
  const bare = host.replace(/^\[|\]$/g, '');
  if (isBlockedIp(bare)) return { status: 'blocked' };
  if (bare.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) {
    return {
      status: 'ok',
      address: bare,
      family: bare.includes(':') ? 6 : 4,
    };
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dnsLookup(bare, { all: true, verbatim: true });
  } catch {
    return { status: 'unresolved' };
  }
  if (records.length === 0) return { status: 'unresolved' };
  if (records.some((record) => isBlockedIp(record.address))) {
    return { status: 'blocked' };
  }
  const chosen = records[0];
  if (!chosen) return { status: 'unresolved' };
  return {
    status: 'ok',
    address: chosen.address,
    family: chosen.family === 6 ? 6 : 4,
  };
}

function readPinned(
  url: URL,
  target: { address: string; family: 4 | 6 },
  timeoutMs: number,
): Promise<
  | { status: number; type: string; bytes: Uint8Array }
  | { redirect: string | null }
  | { code: string }
> {
  return new Promise((resolve) => {
    if (timeoutMs <= 0) {
      resolve({ code: 'link_unread' });
      return;
    }
    let settled = false;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const finish = (
      result:
        | { status: number; type: string; bytes: Uint8Array }
        | { redirect: string | null }
        | { code: string },
    ) => {
      if (settled) return;
      settled = true;
      if (deadline) clearTimeout(deadline);
      resolve(result);
    };
    const req = https.request(
      {
        hostname: target.address,
        port: url.port || 443,
        servername: url.hostname.replace(/^\[|\]$/g, ''),
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: {
          Host: url.host,
          'User-Agent': USER_AGENT,
          Accept: 'text/html,image/*,*/*;q=0.1',
          'Accept-Encoding': 'identity',
        },
        timeout: timeoutMs,
        lookup: (_hostname, _options, callback) => {
          callback(null, target.address, target.family);
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          const redirect =
            typeof response.headers.location === 'string'
              ? response.headers.location
              : null;
          // Destroy instead of resume — a large redirect body must not stay open.
          response.destroy();
          finish({ redirect });
          return;
        }
        const type = String(response.headers['content-type'] ?? '')
          .split(';')[0]
          ?.trim();
        const chunks: Buffer[] = [];
        let total = 0;
        response.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > REFERENCE_BYTE_LIMIT) {
            response.destroy();
            finish({ code: 'link_too_large' });
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          finish({
            status,
            type: type ?? '',
            bytes: Buffer.concat(chunks),
          });
        });
        response.on('error', () => finish({ code: 'link_unread' }));
      },
    );
    deadline = setTimeout(() => {
      req.destroy();
      finish({ code: 'link_unread' });
    }, timeoutMs);
    req.on('timeout', () => {
      req.destroy();
      finish({ code: 'link_unread' });
    });
    req.on('error', () => finish({ code: 'link_unread' }));
    req.end();
  });
}

function tagName(tag: string): string {
  return (tag.replace(/^\s*\/?/, '').split(/[\s/]/)[0] ?? '').toLowerCase();
}

/**
 * ASCII-only fold so offsets stay aligned with `raw`. `toLowerCase()` can
 * change length (e.g. Turkish İ), which breaks skipUntilEndTag.
 */
function asciiFold(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : raw[i]!;
  }
  return out;
}

/** Drop tags, and the inside of script and style, without a tag expression. */
function visibleText(bytes: Uint8Array): string {
  const raw = new TextDecoder().decode(bytes);
  // One folded copy — skipUntilEndTag must not rescan the whole string.
  const folded = asciiFold(raw);
  let text = '';
  let index = 0;
  while (index < raw.length) {
    const open = raw.indexOf('<', index);
    if (open < 0) {
      text += raw.slice(index);
      break;
    }
    text += `${raw.slice(index, open)} `;
    const close = raw.indexOf('>', open + 1);
    if (close < 0) break;
    const name = tagName(raw.slice(open + 1, close));
    const selfClosing = raw[close - 1] === '/';
    index = close + 1;
    if (!selfClosing && (name === 'script' || name === 'style')) {
      index = skipUntilEndTag(raw, folded, index, name);
    }
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 8000);
}

function skipUntilEndTag(
  raw: string,
  lower: string,
  from: number,
  name: string,
): number {
  const at = lower.indexOf(`</${name}`, from);
  if (at < 0) return raw.length;
  const close = raw.indexOf('>', at + name.length + 2);
  return close < 0 ? raw.length : close + 1;
}

async function readPublicReference(link: string): Promise<ReferenceResult> {
  const deadlineAt = Date.now() + REFERENCE_DEADLINE_MS;
  let current = normalizeThemeLink(link);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (remainingMs(deadlineAt) <= 0) {
      return { kind: 'error', code: 'link_unread' };
    }
    if (!isPublicHttpsUrl(current)) {
      return { kind: 'error', code: 'link_private' };
    }
    const url = new URL(current);
    const looked = await withDeadline(
      pinnedAddress(url.hostname),
      remainingMs(deadlineAt),
    );
    if (!looked.ok) return { kind: 'error', code: 'link_unread' };
    const target = looked.value;
    if (target.status === 'blocked') {
      return { kind: 'error', code: 'link_private' };
    }
    if (target.status !== 'ok') {
      return { kind: 'error', code: 'link_unread' };
    }
    const read = await readPinned(url, target, remainingMs(deadlineAt));
    if ('code' in read) return { kind: 'error', code: read.code };
    if ('redirect' in read) {
      if (!read.redirect) return { kind: 'error', code: 'link_redirect' };
      let next: URL;
      try {
        next = new URL(read.redirect, url);
      } catch {
        return { kind: 'error', code: 'link_redirect' };
      }
      current = next.toString();
      continue;
    }
    if (read.status < 200 || read.status >= 300) {
      return { kind: 'error', code: 'link_unread' };
    }
    if (IMAGE_TYPES.has(read.type)) {
      return {
        kind: 'image',
        image: {
          mediaType: read.type,
          dataBase64: Buffer.from(read.bytes).toString('base64'),
        },
      };
    }
    return { kind: 'text', text: visibleText(read.bytes) };
  }
  return { kind: 'error', code: 'link_redirect' };
}

export async function POST(request: NextRequest) {
  const authToken = parseBearerToken(request.headers.get('Authorization'));
  if (!authToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = schemaProposeTheme.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Check the link, note, and screenshots.' },
      { status: 400 },
    );
  }

  const authDeadlineAt = Date.now() + AUTH_DEADLINE_MS;
  const spaceLookup = await withDeadline(
    findSpaceById({ id: parsed.data.spaceId }, { db }),
    remainingMs(authDeadlineAt),
  );
  if (!spaceLookup.ok) {
    return NextResponse.json({ error: 'theme_failed' }, { status: 504 });
  }
  const space = spaceLookup.value;
  if (!space) {
    return NextResponse.json({ error: 'Space not found' }, { status: 404 });
  }
  const authLookup = await withDeadline(
    authorizeSpacePanelInteraction({
      spaceSlug: space.slug,
      authToken,
    }),
    remainingMs(authDeadlineAt),
  );
  if (!authLookup.ok) {
    return NextResponse.json({ error: 'theme_failed' }, { status: 504 });
  }
  const interactionAuth = authLookup.value;
  if (!interactionAuth.authorized) {
    return NextResponse.json(
      { error: interactionAuth.message },
      { status: 403 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json({ error: 'theme_unavailable' }, { status: 503 });
  }

  const images = (parsed.data.images ?? []).filter((image) =>
    IMAGE_TYPES.has(image.mediaType),
  );
  const documents = (parsed.data.documents ?? []).filter(
    (document) =>
      document.mediaType === PDF_TYPE ||
      document.mediaType.startsWith('text/') ||
      document.name.toLowerCase().endsWith('.pdf'),
  );
  const note = parsed.data.note?.trim() ?? '';
  const link = normalizeThemeLink(parsed.data.link?.trim() ?? '');
  if (!note && !link && images.length === 0 && documents.length === 0) {
    return NextResponse.json({ error: 'theme_empty' }, { status: 400 });
  }

  let reference = '';
  let unreadLink = false;
  const content: Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | {
        type: 'file';
        file: { filename: string; file_data: string };
      }
  > = [];
  const hasOtherReference =
    Boolean(note) || images.length > 0 || documents.length > 0;

  if (link) {
    const read = await readPublicReference(link);
    if (read.kind === 'error') {
      // A private or non-public address is still refused. An unread public
      // page must not block a proposal that already has another reference.
      if (read.code === 'link_private' || !hasOtherReference) {
        return NextResponse.json({ error: read.code }, { status: 400 });
      }
      unreadLink = true;
    } else if (read.kind === 'text') {
      reference = read.text;
    } else {
      content.push({
        type: 'image_url',
        image_url: {
          url: `data:${read.image.mediaType};base64,${read.image.dataBase64}`,
        },
      });
    }
  }

  for (const image of images) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:${image.mediaType};base64,${image.dataBase64}` },
    });
  }

  const attachmentText: string[] = [];
  for (const document of documents) {
    const isPdf =
      document.mediaType === PDF_TYPE ||
      document.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      content.push({
        type: 'file',
        file: {
          filename: document.name || 'brand.pdf',
          file_data: `data:${PDF_TYPE};base64,${document.dataBase64}`,
        },
      });
      continue;
    }
    try {
      const text = Buffer.from(document.dataBase64, 'base64')
        .toString('utf8')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 8000);
      if (text) {
        attachmentText.push(`Attachment ${document.name}: ${text}`);
      }
    } catch {
      // Skip a document that is not readable text.
    }
  }

  // Text first, then images — OpenRouter parses multimodal content that way.
  content.unshift({
    type: 'text',
    text: [
      'Extract a brand theme from the references. Reply with JSON only:',
      '{"accent":"#RRGGBB","accentDeep":"#RRGGBB","paper":"#RRGGBB","ink":"#RRGGBB","button":"square|soft|pill","fontHeading":"Manrope","fontBody":"DM Sans","card":"square|soft","labelCase":"upper|sentence","paperDark":"#RRGGBB","inkDark":"#RRGGBB","accentEnd":"#RRGGBB","selection":"#RRGGBB","selectionDark":"#RRGGBB","panel":"#RRGGBB","panelDark":"#RRGGBB","line":"#RRGGBB","lineDark":"#RRGGBB","muted":"#RRGGBB","mutedDark":"#RRGGBB","input":"#RRGGBB","inputDark":"#RRGGBB","raised":"#RRGGBB","raisedDark":"#RRGGBB","toggle":"#RRGGBB","toggleDark":"#RRGGBB"}',
      'If screenshots or images are attached, read their colours — that is enough.',
      'accent is the solid button colour. accentDeep is darker, for text on the light page.',
      'paper is the light-mode page background. ink is the light-mode text colour.',
      'button is "pill" when the references show fully rounded ends, "soft" when they show a modest corner, otherwise "square".',
      'fontHeading is the heading typeface name. fontBody is the body and label typeface name. Use the names in the references. Omit both when no font is named.',
      'card is "soft" when cards have rounded corners around 16 px, otherwise "square".',
      'labelCase is "sentence" when labels stay in sentence case. Otherwise "upper".',
      'paperDark and inkDark are the dark-mode page and text when the references name them. Light mode uses paper and ink. Omit both to swap the light paper and ink in dark mode.',
      'accentEnd is the second stop when the primary button is a gradient. Omit it for a solid fill.',
      'selection is the light-mode selected-navigation colour. selectionDark is the dark-mode selected-navigation colour. Omit either to tint that mode with the accent. Keep the accent for the main action.',
      'panel and panelDark are card and drawer surfaces. line and lineDark are borders. muted and mutedDark are secondary text. input and inputDark are search and field surfaces. raised and raisedDark are unselected control surfaces. toggle and toggleDark are selected control surfaces. Name each when the references show it. Omit a colour the references do not name.',
      'Button text stays readable. Do not use white on a light accent.',
      note ? `Note from the member: ${note}` : '',
      unreadLink
        ? 'The supplied link could not be read. Use the other references.'
        : '',
      reference ? `Text from the link: ${reference}` : '',
      ...attachmentText,
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const model =
    process.env.OPENROUTER_THEME_MODEL?.trim() ||
    'google/gemini-3.5-flash-lite';
  // Same attribution headers as chat — many OpenRouter keys reject calls without them.
  const referer =
    process.env.OPENROUTER_HTTP_REFERER?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL?.trim()
      ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`
      : '') ||
    'https://hypha.earth';
  const title = process.env.OPENROUTER_APP_TITLE?.trim() || 'Hypha Platform';
  let completion: Response;
  try {
    completion = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      // Vision + JSON needs more headroom than a text-only chat turn.
      signal: AbortSignal.timeout(60_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': referer,
        'X-Title': title,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [{ role: 'user', content }],
      }),
    });
  } catch (cause) {
    console.error('theme propose openrouter request failed', cause);
    return NextResponse.json({ error: 'theme_failed' }, { status: 502 });
  }

  if (!completion.ok) {
    console.error('theme propose openrouter', completion.status);
    // Auth / missing-key style failures are "not available", not "bad brand input".
    if (completion.status === 401 || completion.status === 403) {
      return NextResponse.json({ error: 'theme_unavailable' }, { status: 503 });
    }
    return NextResponse.json({ error: 'theme_failed' }, { status: 502 });
  }

  let payload: unknown;
  try {
    payload = await completion.json();
  } catch {
    return NextResponse.json({ error: 'theme_failed' }, { status: 502 });
  }
  if (!payload || typeof payload !== 'object') {
    return NextResponse.json({ error: 'theme_failed' }, { status: 502 });
  }
  const choices = (payload as { choices?: unknown }).choices;
  const first = Array.isArray(choices) ? choices[0] : undefined;
  const reply =
    first && typeof first === 'object'
      ? (first as { message?: { content?: unknown } }).message?.content
      : undefined;
  const theme = parseThemeJson(reply);
  if (!theme) {
    return NextResponse.json({ error: 'theme_unreadable' }, { status: 422 });
  }

  return NextResponse.json({ theme });
}
