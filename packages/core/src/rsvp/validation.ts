import { z } from 'zod';
import { storableText } from '../common/storable-text';
import type { RsvpQuestion } from './form';
import { RSVP_ATTENDANCE_OPTIONS, type RsvpAnswers } from './types';

const text = (max: number) =>
  z.string().transform(storableText).pipe(z.string().trim().max(max));

/**
 * Where the guest came from. It never blocks an RSVP: a value of another type is dropped and a
 * long one is cut.
 */
const tracking = (max: number) =>
  z
    .string()
    .transform(
      (value) => storableText(value.trim().slice(0, max)).trim() || undefined,
    )
    .optional()
    .catch(undefined);

const utmSchema = z
  .object({
    source: tracking(200),
    medium: tracking(200),
    campaign: tracking(200),
    term: tracking(200),
    content: tracking(200),
  })
  .transform((value): Record<string, string> | undefined => {
    const entries = Object.entries(value).filter(
      (entry): entry is [string, string] => Boolean(entry[1]),
    );
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  })
  .optional()
  .catch(undefined);

function answerSchema(question: RsvpQuestion) {
  switch (question.type) {
    case 'text':
      return text(question.maxLength);
    case 'single':
      return z.enum(question.options as [string, ...string[]]);
    case 'multiple':
      return z
        .array(z.enum(question.options as [string, ...string[]]))
        .max(question.options.length)
        .transform((values) => [...new Set(values)]);
    case 'scale':
      return z.number().int().min(question.min).max(question.max);
  }
}

/** Without inherited names, so an unanswered question called `constructor` reads as missing. */
const ownKeysOnly = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.assign(Object.create(null), value)
    : value;

/** The answers to one question list. Keys outside it are refused; empty answers are left out. */
export function rsvpAnswersSchema(questions: readonly RsvpQuestion[]) {
  const answers = z
    .object(
      Object.fromEntries(
        questions.map((question): [string, z.ZodTypeAny] => [
          question.key,
          answerSchema(question).optional(),
        ]),
      ),
    )
    .strict()
    .transform(
      (answers) =>
        Object.fromEntries(
          Object.entries(answers).filter(
            ([, value]) =>
              value !== undefined &&
              value !== '' &&
              !(Array.isArray(value) && value.length === 0),
          ),
        ) as RsvpAnswers,
    );
  return z.preprocess(ownKeysOnly, answers);
}

/**
 * The body of `PUT /api/v1/rsvp/[eventSlug]/me`. Other top-level keys are dropped, `email`
 * included: the server reads it from the verified account, or gets it from a confirmed link.
 */
export function rsvpBodySchema(questions: readonly RsvpQuestion[]) {
  return z.object({
    /** The `formVersion` of the event read the guest filled in. */
    formVersion: z.string(),
    /** Left out by someone with a profile: the profile's name is used, last name included. */
    firstName: text(100).optional(),
    /** Optional. Without it, a sent first name is the whole name. */
    lastName: text(100).optional(),
    attendance: z.enum(RSVP_ATTENDANCE_OPTIONS),
    answers: rsvpAnswersSchema(questions).default({}),
    contactConsent: z.boolean().default(false),
    participantsConsent: z.boolean().default(false),
    /**
     * Where the event emails go: the sign-in's address, or another one, sent on its own to
     * `/me/email`. Left out, a saved RSVP keeps what it has and a new one takes the sign-in's.
     */
    emailChoice: z.enum(['account', 'other']).optional(),
    /** The language the guest saw the form in. */
    lang: tracking(20),
    ref: tracking(100),
    utm: utmSchema,
  });
}

/** The body of `PATCH /api/v1/rsvp/[eventSlug]/me`: the only change it makes. */
export const joinLiveBodySchema = z
  .object({ attendance: z.literal('both') })
  .strict();

/** The body of `POST /api/v1/rsvp/[eventSlug]/me/email`. */
export const rsvpEmailBodySchema = z.union([
  z.object({ use: z.literal('account') }).strict(),
  z
    .object({
      email: z.string().trim().toLowerCase().max(254).email(),
    })
    .strict(),
]);

export type RsvpEmailInput = { use: 'account' } | { email: string };

/** What the page sends. */
export type RsvpBodyInput = {
  formVersion: string;
  firstName?: string;
  lastName?: string;
  attendance: (typeof RSVP_ATTENDANCE_OPTIONS)[number];
  answers?: RsvpAnswers;
  contactConsent?: boolean;
  participantsConsent?: boolean;
  emailChoice?: 'account' | 'other';
  lang?: string;
  ref?: string;
  utm?: {
    source?: string;
    medium?: string;
    campaign?: string;
    term?: string;
    content?: string;
  };
};
