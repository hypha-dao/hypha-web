import { describe, expect, it } from 'vitest';
import example from '../../../scripts/rsvp-events/example.json';
import { rsvpFormSchema } from '../form';
import { referralCodeBase, referralCodeCandidates } from '../referral-code';
import { rsvpBodySchema } from '../validation';

const schema = rsvpBodySchema(rsvpFormSchema.parse(example.form).questions);
const parse = (body: Record<string, unknown>) =>
  schema.safeParse({ formVersion: 'v1', attendance: 'live', ...body });
const value = (body: Record<string, unknown>) =>
  schema.parse({ formVersion: 'v1', attendance: 'live', ...body });

describe('RSVP body', () => {
  it('needs only the form version and the attendance; consents default to false', () => {
    expect(value({})).toMatchObject({
      attendance: 'live',
      answers: {},
      contactConsent: false,
      participantsConsent: false,
    });
    expect(schema.safeParse({ formVersion: 'v1' }).success).toBe(false);
    expect(schema.safeParse({ attendance: 'live' }).success).toBe(false);
    expect(parse({ attendance: 'maybe' }).success).toBe(false);
  });

  it('takes a consent only as the boolean true', () => {
    expect(value({ contactConsent: true }).contactConsent).toBe(true);
    expect(parse({ contactConsent: 'true' }).success).toBe(false);
    expect(parse({ participantsConsent: 1 }).success).toBe(false);
  });

  it('drops an email sent in the body', () => {
    expect(value({ email: 'sent@example.test' })).not.toHaveProperty('email');
  });

  it('accepts answers of every question type and leaves empty ones out', () => {
    expect(
      value({
        answers: {
          domains: ['business_teams', 'business_teams'],
          frontiers: [],
          why_here: '  to learn ',
          invited_by: '   ',
          journey: 0,
          whats_next: 'ready_to_experiment',
        },
      }).answers,
    ).toEqual({
      domains: ['business_teams'],
      why_here: 'to learn',
      journey: 0,
      whats_next: 'ready_to_experiment',
    });
  });

  it.each([
    ['an unknown question', { shoe_size: 'x' }],
    ['an inherited name as a key', { constructor: 'x' }],
    ['an unknown option', { whats_next: 'x' }],
    ['an unknown option in a list', { domains: ['x'] }],
    ['a text over its limit', { why_here: 'a'.repeat(501) }],
    ['a number off the scale', { journey: 11 }],
    ['a fraction on the scale', { journey: 1.5 }],
    ['an object where text goes', { why_here: { a: 1 } }],
  ])('refuses %s', (_name, answers) => {
    expect(parse({ answers }).success).toBe(false);
  });

  it('keeps a question with an inherited name optional', () => {
    const named = rsvpBodySchema([
      { key: 'constructor', type: 'text', maxLength: 10 },
    ]);
    const answersOf = (body: object) =>
      named.parse({ formVersion: 'v1', attendance: 'live', ...body }).answers;
    expect(answersOf({})).toEqual({});
    expect(answersOf({ answers: {} })).toEqual({});
    expect(answersOf({ answers: { constructor: 'x' } })).toEqual({
      constructor: 'x',
    });
    for (const answers of [[], 'x', null])
      expect(parse({ answers }).success).toBe(false);
  });

  it('never refuses an RSVP over its ref or UTM values', () => {
    const body = value({
      ref: 42,
      utm: { source: 'x'.repeat(900), medium: 7, other: 'y' },
    });
    expect(body.ref).toBeUndefined();
    expect(body.utm).toEqual({ source: 'x'.repeat(200) });
    expect(value({ utm: 'x' }).utm).toBeUndefined();
    expect(value({ utm: {} }).utm).toBeUndefined();
  });

  it('never stores half an emoji, which the database refuses', () => {
    const body = value({
      utm: { campaign: 'x'.repeat(199) + '🌱' },
      answers: { why_here: 'a\ud83db 🌱' },
    });
    expect(body.utm).toEqual({ campaign: 'x'.repeat(199) });
    expect(body.answers).toEqual({ why_here: 'ab 🌱' });
  });

  it('removes the NUL character, which the database refuses', () => {
    const body = value({
      firstName: 'A\0da',
      ref: 'co\0de',
      answers: { why_here: 'h\0i' },
    });
    expect(body.firstName).toBe('Ada');
    expect(body.ref).toBe('code');
    expect(body.answers).toEqual({ why_here: 'hi' });
  });
});

describe('referral code', () => {
  it.each([
    ['Ada', 'ada'],
    ['Zoë K.', 'zoe-k'],
    ['--a__b--', 'a-b'],
    ['木', 'guest'],
    ['', 'guest'],
    [null, 'guest'],
  ])('makes %j into %j', (nickname, code) => {
    expect(referralCodeBase(nickname)).toBe(code);
  });

  it('offers the nickname first, then numbers, then random endings', () => {
    const codes = [...referralCodeCandidates('Ada', () => 'f00d')];
    expect(codes.slice(0, 3)).toEqual(['ada', 'ada-2', 'ada-3']);
    expect(codes.at(-1)).toBe('ada-f00d');
    for (const code of codes) expect(code).toMatch(/^[a-z0-9][a-z0-9-]{0,39}$/);
  });
});
