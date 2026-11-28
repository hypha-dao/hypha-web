import {
  sanitizeSpaceScreenLabels,
  SPACE_SCREEN_LABEL_LOCALES,
  SPACE_SCREEN_LAYOUT_KEYS,
  type SpaceScreenLabelLocale,
  type SpaceScreenLabelMap,
  type SpaceScreenLayoutKey,
} from '../screen-layout';

const TRANSLATION_TIMEOUT_MS = 8000;

type TranslationJob = {
  key: SpaceScreenLayoutKey;
  text: string;
  missing: SpaceScreenLabelLocale[];
};

function openRouterHeaders(apiKey: string): Record<string, string> {
  const referer =
    process.env.OPENROUTER_HTTP_REFERER?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    (process.env.VERCEL_URL?.trim()
      ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`
      : '') ||
    'https://hypha.earth';
  const title = process.env.OPENROUTER_APP_TITLE?.trim() || 'Hypha Platform';
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': referer,
    'X-Title': title,
  };
}

/** Read a model JSON object of screen id to locale to label. */
export function parseScreenLabelTranslations(
  raw: string,
): Partial<
  Record<SpaceScreenLayoutKey, Partial<Record<SpaceScreenLabelLocale, string>>>
> {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) return {};
  const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const result: Partial<
    Record<
      SpaceScreenLayoutKey,
      Partial<Record<SpaceScreenLabelLocale, string>>
    >
  > = {};
  for (const key of SPACE_SCREEN_LAYOUT_KEYS) {
    const entry = (parsed as Record<string, unknown>)[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const cleaned: Partial<Record<SpaceScreenLabelLocale, string>> = {};
    for (const locale of SPACE_SCREEN_LABEL_LOCALES) {
      const text = (entry as Record<string, unknown>)[locale];
      if (typeof text === 'string' && text.trim()) {
        cleaned[locale] = text.trim().slice(0, 48);
      }
    }
    if (Object.keys(cleaned).length > 0) result[key] = cleaned;
  }
  return result;
}

function jobsFor(labels: SpaceScreenLabelMap): TranslationJob[] {
  const jobs: TranslationJob[] = [];
  for (const key of SPACE_SCREEN_LAYOUT_KEYS) {
    const entry = labels[key];
    if (!entry) continue;
    const present = SPACE_SCREEN_LABEL_LOCALES.filter((locale) =>
      entry[locale]?.trim(),
    );
    const missing = SPACE_SCREEN_LABEL_LOCALES.filter(
      (locale) => !entry[locale]?.trim(),
    );
    const sourceLocale = present[0];
    const text = sourceLocale ? entry[sourceLocale]?.trim() : '';
    if (!text || missing.length === 0) continue;
    jobs.push({ key, text, missing });
  }
  return jobs;
}

async function requestTranslations(
  jobs: TranslationJob[],
  apiKey: string,
): Promise<
  Partial<
    Record<
      SpaceScreenLayoutKey,
      Partial<Record<SpaceScreenLabelLocale, string>>
    >
  >
> {
  const model =
    process.env.OPENROUTER_CHAT_MODEL?.trim() || 'deepseek/deepseek-v4.1-flash';
  const response = await fetch(
    'https://openrouter.ai/api/v1/chat/completions',
    {
      method: 'POST',
      headers: openRouterHeaders(apiKey),
      signal: AbortSignal.timeout(TRANSLATION_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You translate short navigation labels for a community app. Reply with one JSON object only. Keys are the ids you are given. Each value is an object of target locale code to the translated label. Keep each label under 48 characters. Do not translate a label that is already in the target language. No explanations.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              labels: jobs.map((job) => ({
                id: job.key,
                text: job.text,
                to: job.missing,
              })),
            }),
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`Screen label translation failed (${response.status})`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) return {};
  return parseScreenLabelTranslations(content);
}

/**
 * Fill locales a space left blank. No API key, or a failed request, keeps the
 * names that were saved. Display then uses any saved language.
 */
export async function translateMissingScreenLabels(
  labels: SpaceScreenLabelMap | null | undefined,
): Promise<SpaceScreenLabelMap> {
  const sanitized = sanitizeSpaceScreenLabels(labels);
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const jobs = jobsFor(sanitized);
  if (!apiKey || jobs.length === 0) return sanitized;
  try {
    const translated = await requestTranslations(jobs, apiKey);
    const next: SpaceScreenLabelMap = { ...sanitized };
    for (const job of jobs) {
      const incoming = translated[job.key];
      if (!incoming) continue;
      const filled = { ...sanitized[job.key] };
      for (const locale of job.missing) {
        const text = incoming[locale]?.trim();
        if (text) filled[locale] = text;
      }
      next[job.key] = filled;
    }
    return sanitizeSpaceScreenLabels(next);
  } catch {
    return sanitized;
  }
}
