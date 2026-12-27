import { describe, expect, it } from 'vitest';
import example from '../../../scripts/rsvp-events/example.json';
import {
  rsvpEventChangeProblems,
  rsvpEventFileSchema,
  rsvpScaleProblems,
} from '../event-file';

const parse = (over: object = {}) =>
  rsvpEventFileSchema.safeParse({ ...example, ...over });

describe('RSVP event file', () => {
  it('accepts the example, as a draft', () => {
    expect(rsvpEventFileSchema.parse(example)).toMatchObject({
      status: 'draft',
      startsAt: new Date('2030-01-15T14:00:00Z'),
    });
    expect(parse({ joinUrl: null }).success).toBe(true);
  });

  it.each([
    ['a date without its offset', { startsAt: '2030-01-15T14:00:00' }],
    ['an end before the start', { endsAt: '2030-01-15T13:00:00Z' }],
    ['an unknown time zone', { timeZone: 'Europe/Nowhere' }],
    ['a link that is not https', { joinUrl: 'http://meet.example.com/x' }],
    ['an unknown status', { status: 'archived' }],
    ['a misspelled field', { join_url: 'https://meet.example.com/x' }],
    ['an incomplete form', { form: { ...example.form, texts: {} } }],
  ])('refuses %s', (_name, over) => {
    expect(parse(over).success).toBe(false);
  });
});

describe('the length of a scale', () => {
  const withMax = (max: number) => {
    const { form } = rsvpEventFileSchema.parse(example);
    return {
      ...form,
      questions: form.questions.map((question) =>
        question.type === 'scale' ? { ...question, min: 0, max } : question,
      ),
    };
  };

  it('is limited for a new event, and for a scale that changes', () => {
    expect(rsvpScaleProblems(withMax(20))).toEqual([]);
    const problems = ['the scale journey has more than 20 steps'];
    expect(rsvpScaleProblems(withMax(21))).toEqual(problems);
    expect(rsvpScaleProblems(withMax(31), withMax(30))).toEqual(problems);
  });

  it('does not stop an event that already has a longer one', () => {
    expect(rsvpScaleProblems(withMax(30), withMax(30))).toEqual([]);
    expect(parse({ form: withMax(30) }).success).toBe(true);
  });
});

describe('changing an RSVP event', () => {
  const file = rsvpEventFileSchema.parse(example);
  const current = {
    space: file.space,
    status: 'open' as const,
    form: file.form,
    hasRsvps: false,
  };
  const reworded = { ...file, status: 'open' as const };
  const shorter = {
    ...reworded,
    form: { ...file.form, questions: file.form.questions.slice(1) },
  };
  const problems = (over: object, next = shorter) =>
    rsvpEventChangeProblems({ ...current, ...over }, next);

  it('removes no question while someone may be answering, or has', () => {
    expect(problems({})[0]).toContain('it is open');
    expect(problems({ status: 'closed', hasRsvps: true })[0]).toContain(
      'it has RSVPs',
    );
  });

  it('closing in the same step is not enough', () => {
    expect(
      rsvpEventChangeProblems(current, { ...shorter, status: 'closed' }),
    ).toHaveLength(1);
  });

  it('removes a question from a draft, or once closed without RSVPs', () => {
    expect(problems({ status: 'draft' })).toEqual([]);
    expect(problems({ status: 'closed' })).toEqual([]);
  });

  it('takes other changes at any time', () => {
    expect(problems({ hasRsvps: true }, reworded)).toEqual([]);
  });

  it('keeps the space, and never hides an event that was open', () => {
    expect(problems({ space: 'other' }, reworded)).toHaveLength(1);
    expect(
      rsvpEventChangeProblems(current, { ...file, status: 'draft' }),
    ).toHaveLength(1);
  });
});
