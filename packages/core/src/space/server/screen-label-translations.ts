import {
  sanitizeSpaceNoun,
  sanitizeSpaceOverviewLabels,
  sanitizeSpaceScreenLabels,
  SPACE_OVERVIEW_SECTION_KEYS,
  SPACE_SCREEN_LABEL_LOCALES,
  SPACE_SCREEN_LAYOUT_KEYS,
  type SpaceNoun,
  type SpaceOverviewLabelMap,
  type SpaceScreenLabelLocale,
  type SpaceScreenLabelMap,
  type SpaceScreenLayoutKey,
} from '../screen-layout';

const TRANSLATION_TIMEOUT_MS = 8000;

type TranslationJob<K extends string> = {
  key: K;
  text: string;
  missing: SpaceScreenLabelLocale[];
};

type LocaleLabelMap<K extends string> = Partial<
  Record<K, Partial<Record<SpaceScreenLabelLocale, string>>>
>;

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

/** Read a model JSON object of id to locale to label, keeping only known ids. */
export function parseLabelTranslations<K extends string>(
  raw: string,
  keys: readonly K[],
): LocaleLabelMap<K> {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start) return {};
  const parsed = JSON.parse(raw.slice(start, end + 1)) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const result: LocaleLabelMap<K> = {};
  for (const key of keys) {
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

/** Read a model JSON object of screen id to locale to label. */
export function parseScreenLabelTranslations(
  raw: string,
): Partial<
  Record<SpaceScreenLayoutKey, Partial<Record<SpaceScreenLabelLocale, string>>>
> {
  return parseLabelTranslations(raw, SPACE_SCREEN_LAYOUT_KEYS);
}

function jobsFor<K extends string>(
  keys: readonly K[],
  labels: LocaleLabelMap<K>,
): TranslationJob<K>[] {
  const jobs: TranslationJob<K>[] = [];
  for (const key of keys) {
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

async function requestTranslations<K extends string>(
  jobs: TranslationJob<K>[],
  apiKey: string,
): Promise<LocaleLabelMap<K>> {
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
  return parseLabelTranslations(
    content,
    jobs.map((job) => job.key),
  );
}

/**
 * Fill locales a space left blank. No API key, or a failed request, keeps the
 * names that were saved. Display then uses any saved language.
 */
async function translateMissingLabels<K extends string>(
  keys: readonly K[],
  labels: LocaleLabelMap<K> | null | undefined,
  sanitize: (labels: LocaleLabelMap<K> | null | undefined) => LocaleLabelMap<K>,
): Promise<LocaleLabelMap<K>> {
  const sanitized = sanitize(labels);
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  const jobs = jobsFor(keys, sanitized);
  if (!apiKey || jobs.length === 0) return sanitized;
  try {
    const translated = await requestTranslations(jobs, apiKey);
    const next: LocaleLabelMap<K> = { ...sanitized };
    for (const job of jobs) {
      const incoming = translated[job.key];
      const current = sanitized[job.key];
      if (!incoming || !current) continue;
      const filled: Partial<Record<SpaceScreenLabelLocale, string>> = {
        ...current,
      };
      for (const locale of job.missing) {
        const text = incoming[locale]?.trim();
        if (text) filled[locale] = text;
      }
      next[job.key] = filled;
    }
    return sanitize(next);
  } catch {
    return sanitized;
  }
}

export async function translateMissingScreenLabels(
  labels: SpaceScreenLabelMap | null | undefined,
): Promise<SpaceScreenLabelMap> {
  return translateMissingLabels(
    SPACE_SCREEN_LAYOUT_KEYS,
    labels,
    sanitizeSpaceScreenLabels,
  );
}

/** Fill locales left blank on an overview section title. */
export async function translateMissingOverviewLabels(
  labels: SpaceOverviewLabelMap | null | undefined,
): Promise<SpaceOverviewLabelMap> {
  return translateMissingLabels(
    SPACE_OVERVIEW_SECTION_KEYS,
    labels,
    sanitizeSpaceOverviewLabels,
  );
}

/**
 * Fill locales left blank on a custom noun ("Other").
 * Preset kinds already have a translation for every language.
 */
export async function translateMissingNoun(
  noun: SpaceNoun,
): Promise<SpaceNoun> {
  const cleaned = sanitizeSpaceNoun(noun);
  if (cleaned.kind !== 'other' || Object.keys(cleaned.custom).length === 0) {
    return cleaned;
  }
  const translated = await translateMissingLabels(
    ['word'] as const,
    { word: cleaned.custom },
    (labels) => {
      const next = sanitizeSpaceNoun({
        kind: 'other',
        custom: labels?.word,
      });
      return { word: next.custom };
    },
  );
  return sanitizeSpaceNoun({ kind: 'other', custom: translated.word });
}
