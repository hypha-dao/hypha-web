import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  authorizeSpacePanelInteraction,
  findSpaceById,
} from '@hypha-platform/core/server';
import {
  fitBrandTheme,
  isPublicHttpsUrl,
  type SpaceTheme,
} from '@hypha-platform/core/space/theme';
import { db } from '@hypha-platform/storage-postgres';
import { parseBearerToken } from '@web/utils/parse-bearer-token';

const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const schemaProposeTheme = z.object({
  spaceId: z.number().int().positive(),
  link: z.string().max(2000).optional(),
  note: z.string().max(1000).optional(),
  images: z
    .array(
      z.object({
        mediaType: z.string().max(40),
        dataBase64: z.string().max(2_000_000),
      }),
    )
    .max(4)
    .optional(),
});

type ImagePart = { mediaType: string; dataBase64: string };

function parseThemeJson(text: string): SpaceTheme | null {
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
    };
    return fitBrandTheme(parsed);
  } catch {
    return null;
  }
}

async function readPublicReference(
  link: string,
): Promise<
  | { kind: 'text'; text: string }
  | { kind: 'image'; image: ImagePart }
  | { kind: 'error'; message: string }
> {
  if (!isPublicHttpsUrl(link)) {
    return { kind: 'error', message: 'Use a public https link.' };
  }
  const response = await fetch(link, {
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'text/html,image/*,*/*;q=0.1' },
  });
  if (response.status >= 300 && response.status < 400) {
    return {
      kind: 'error',
      message: 'That link redirects. Paste the final https address.',
    };
  }
  if (!response.ok) {
    return { kind: 'error', message: 'That link could not be read.' };
  }
  const type = (response.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim();
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > 1_500_000) {
    return { kind: 'error', message: 'That link is too large.' };
  }
  if (IMAGE_TYPES.has(type)) {
    return {
      kind: 'image',
      image: {
        mediaType: type,
        dataBase64: Buffer.from(bytes).toString('base64'),
      },
    };
  }
  const raw = new TextDecoder().decode(bytes);
  const text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 8000);
  return { kind: 'text', text };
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

  const space = await findSpaceById({ id: parsed.data.spaceId }, { db });
  if (!space) {
    return NextResponse.json({ error: 'Space not found' }, { status: 404 });
  }
  const interactionAuth = await authorizeSpacePanelInteraction({
    spaceSlug: space.slug,
    authToken,
  });
  if (!interactionAuth.authorized) {
    return NextResponse.json(
      { error: interactionAuth.message },
      { status: 403 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Theme proposals need Hypha AI, and it is not configured.' },
      { status: 503 },
    );
  }

  const images = (parsed.data.images ?? []).filter((image) =>
    IMAGE_TYPES.has(image.mediaType),
  );
  const note = parsed.data.note?.trim() ?? '';
  const link = parsed.data.link?.trim() ?? '';
  if (!note && !link && images.length === 0) {
    return NextResponse.json(
      { error: 'Add a link, screenshots, or your colours.' },
      { status: 400 },
    );
  }

  let reference = '';
  const content: Array<
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
  > = [];

  if (link) {
    const read = await readPublicReference(link);
    if (read.kind === 'error') {
      return NextResponse.json({ error: read.message }, { status: 400 });
    }
    if (read.kind === 'text') reference = read.text;
    else {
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

  content.unshift({
    type: 'text',
    text: [
      'Extract a brand theme. Reply with JSON only:',
      '{"accent":"#RRGGBB","accentDeep":"#RRGGBB","paper":"#RRGGBB","ink":"#RRGGBB","button":"square"}',
      'accent is the solid button colour. accentDeep is darker, for text on the light page.',
      'paper is the page background. ink is the text colour.',
      'button is "soft" only when the references show rounded corners. Otherwise "square".',
      note ? `Note from the member: ${note}` : '',
      reference ? `Text from the link: ${reference}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const model =
    process.env.OPENROUTER_THEME_MODEL?.trim() || 'google/gemini-2.5-flash';
  let completion: Response;
  try {
    completion = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [{ role: 'user', content }],
      }),
    });
  } catch {
    return NextResponse.json(
      { error: 'The theme proposal did not finish.' },
      { status: 502 },
    );
  }

  if (!completion.ok) {
    return NextResponse.json(
      { error: 'The theme proposal did not finish.' },
      { status: 502 },
    );
  }

  const payload = (await completion.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const text = payload.choices?.[0]?.message?.content ?? '';
  const theme = parseThemeJson(text);
  if (!theme) {
    return NextResponse.json(
      { error: 'A theme could not be read from that brand material.' },
      { status: 422 },
    );
  }

  return NextResponse.json({ theme });
}
