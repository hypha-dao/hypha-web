import { describe, expect, it } from 'vitest';
import {
  QUEST_ROSTER_UNAVAILABLE_MESSAGE,
  questWriteErrorResponse,
} from '../quest-write-error';

describe('questWriteErrorResponse', () => {
  it('returns 503 when the space roster cannot be read', async () => {
    const res = questWriteErrorResponse('invalid_input', 'roster_unavailable');
    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toEqual({
      error: QUEST_ROSTER_UNAVAILABLE_MESSAGE,
      code: 'roster_unavailable',
    });
  });

  it('returns 400 for an ordinary invalid_input refusal', async () => {
    const res = questWriteErrorResponse('invalid_input', 'assignees');
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'Invalid Quest data.',
      code: 'invalid_input',
    });
  });
});
