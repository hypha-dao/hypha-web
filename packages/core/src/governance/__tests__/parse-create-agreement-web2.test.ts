import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { parseCreateAgreementWeb2 } from '../parse-create-agreement-web2';
import {
  QUEST_DOCUMENT_LABEL,
  QUEST_NAME_LIMIT,
} from '../../space-quests/constants';

const LONG_QUEST_TITLE = 'Ponta do Sol demo community works well on live Hypha';

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Garden beds',
    description: 'Plant the beds this season.',
    creatorId: 1,
    spaceId: 1,
    ...overrides,
  };
}

describe('parseCreateAgreementWeb2 quest titles', () => {
  it('accepts a Quest document title longer than 50 characters', () => {
    expect(LONG_QUEST_TITLE.length).toBeGreaterThan(50);
    expect(LONG_QUEST_TITLE.length).toBeLessThanOrEqual(QUEST_NAME_LIMIT);

    const parsed = parseCreateAgreementWeb2(
      baseInput({
        title: LONG_QUEST_TITLE,
        label: QUEST_DOCUMENT_LABEL,
      }),
    );

    expect(parsed.title).toBe(LONG_QUEST_TITLE);
  });

  it('keeps non-Quest proposal titles capped at 50 characters', () => {
    expect(() =>
      parseCreateAgreementWeb2(baseInput({ title: LONG_QUEST_TITLE })),
    ).toThrow(ZodError);
  });

  it('rejects a Quest document title longer than the published quest name', () => {
    expect(() =>
      parseCreateAgreementWeb2(
        baseInput({
          title: `${'Q'.repeat(QUEST_NAME_LIMIT)}x`,
          label: QUEST_DOCUMENT_LABEL,
        }),
      ),
    ).toThrow(ZodError);
  });
});
