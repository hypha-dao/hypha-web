import { afterEach, describe, expect, it } from 'vitest';
import { sanitizeSpaceNoun } from '../../screen-layout';
import {
  parseScreenLabelTranslations,
  translateMissingNoun,
  translateMissingScreenLabels,
} from '../screen-label-translations';

describe('parseScreenLabelTranslations', () => {
  it('reads labels from a JSON object and ignores extras', () => {
    const parsed = parseScreenLabelTranslations(
      '```json\n{"coherence":{"de":" Bedarf ","nope":"x"},"extra":{"en":"No"}}\n```',
    );
    expect(parsed).toEqual({ coherence: { de: 'Bedarf' } });
  });
});

describe('translateMissingScreenLabels', () => {
  const previousKey = process.env.OPENROUTER_API_KEY;

  afterEach(() => {
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
  });

  it('keeps the saved name when translation is not configured', async () => {
    delete process.env.OPENROUTER_API_KEY;
    await expect(
      translateMissingScreenLabels({ coherence: { en: ' Needs ' } }),
    ).resolves.toEqual({ coherence: { en: 'Needs' } });
  });
});

describe('translateMissingNoun', () => {
  const previousKey = process.env.OPENROUTER_API_KEY;

  afterEach(() => {
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
  });

  it('keeps a custom word when translation is not configured', async () => {
    delete process.env.OPENROUTER_API_KEY;
    await expect(
      translateMissingNoun(
        sanitizeSpaceNoun({ kind: 'other', custom: { nl: ' kring ' } }),
      ),
    ).resolves.toEqual({ kind: 'other', custom: { nl: 'kring' } });
  });

  it('leaves a preset noun untouched', async () => {
    delete process.env.OPENROUTER_API_KEY;
    await expect(
      translateMissingNoun(sanitizeSpaceNoun({ kind: 'community' })),
    ).resolves.toEqual({ kind: 'community', custom: {} });
  });
});
