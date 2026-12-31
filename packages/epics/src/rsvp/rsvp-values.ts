import type {
  LocalisedRsvpQuestion,
  MyRsvpRegistration,
  RsvpAnswers,
  RsvpAttendanceOption,
  RsvpBodyInput,
} from '@hypha-platform/core/rsvp';

/** What the guest has filled in. */
export type RsvpValues = {
  firstName: string;
  lastName: string;
  attendance: RsvpAttendanceOption;
  answers: RsvpAnswers;
  contactConsent: boolean;
  participantsConsent: boolean;
  /** False: the event emails go to `email`, once a link sent there is used. */
  useAccountEmail: boolean;
  email: string;
};

const ACCOUNT_EMAIL = { useAccountEmail: true, email: '' } as const;

/** Enough to catch a slip. The server checks it, and the link proves it. */
export const looksLikeEmail = (value: string): boolean =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** Fields that have a value before the guest touches them. */
export const RSVP_CHOICES = [
  'attendance',
  'contactConsent',
  'participantsConsent',
] as const;
export type RsvpChoice = (typeof RSVP_CHOICES)[number];

export type RsvpTracking = {
  ref?: string;
  utm?: NonNullable<RsvpBodyInput['utm']>;
};

export const EMPTY_VALUES: RsvpValues = {
  firstName: '',
  lastName: '',
  attendance: 'live',
  answers: {},
  contactConsent: false,
  participantsConsent: false,
  ...ACCOUNT_EMAIL,
};

/** The API's limit for each name. */
export const NAME_MAX = 100;

export function valuesOf(registration: MyRsvpRegistration): RsvpValues {
  return {
    firstName: registration.firstName,
    lastName: registration.lastName ?? '',
    attendance: registration.attendance,
    answers: registration.answers,
    contactConsent: registration.contactConsent,
    participantsConsent: registration.participantsConsent,
    ...ACCOUNT_EMAIL,
  };
}

/**
 * The guest's changes on top of their latest saved RSVP. Attendance and consents they left alone
 * keep the saved value, so a consent withdrawn elsewhere stays withdrawn. `seen` is false when they
 * filled in the form without that RSVP in it: then what they left empty is not an answer removed.
 */
export function overSaved(
  registration: MyRsvpRegistration,
  typed: RsvpValues,
  chosen: ReadonlySet<RsvpChoice>,
  seen: boolean,
): RsvpValues {
  const saved = valuesOf(registration);
  return {
    ...saved,
    firstName: typed.firstName,
    lastName: typed.lastName,
    useAccountEmail: typed.useAccountEmail,
    email: typed.email,
    answers: seen ? typed.answers : { ...saved.answers, ...typed.answers },
    ...Object.fromEntries(
      RSVP_CHOICES.filter((key) => chosen.has(key)).map((key) => [
        key,
        typed[key],
      ]),
    ),
  };
}

function fitAnswer(question: LocalisedRsvpQuestion, answer: unknown) {
  switch (question.type) {
    case 'text':
      return typeof answer === 'string'
        ? answer.slice(0, question.maxLength)
        : undefined;
    case 'scale':
      return typeof answer === 'number' &&
        Number.isInteger(answer) &&
        answer >= question.min &&
        answer <= question.max
        ? answer
        : undefined;
    case 'single':
      return question.options.some(({ id }) => id === answer)
        ? (answer as string)
        : undefined;
    case 'multiple': {
      if (!Array.isArray(answer)) return undefined;
      const kept = question.options
        .map(({ id }) => id)
        .filter((id) => answer.includes(id));
      return kept.length > 0 ? kept : undefined;
    }
  }
}

/** The answers that still make sense for these questions. */
export function fitAnswers(
  questions: readonly LocalisedRsvpQuestion[],
  answers: RsvpAnswers,
): RsvpAnswers {
  return Object.fromEntries(
    questions.flatMap((question) => {
      const own = Object.hasOwn(answers, question.key)
        ? fitAnswer(question, answers[question.key])
        : undefined;
      return own === undefined || own === '' ? [] : [[question.key, own]];
    }),
  );
}

/** Undefined for a question or an option the form does not have. */
export function toggleOption(
  questions: readonly LocalisedRsvpQuestion[],
  answers: RsvpAnswers,
  key: string,
  option: string,
): RsvpAnswers | undefined {
  const question = questions.find((own) => own.key === key);
  if (!question || !('options' in question)) return undefined;
  if (!question.options.some(({ id }) => id === option)) return undefined;
  const current = answers[key];
  if (question.type === 'single') {
    const next = { ...answers };
    if (current === option) delete next[key];
    else next[key] = option;
    return next;
  }
  const picked = Array.isArray(current) ? current : [];
  return {
    ...answers,
    [key]: picked.includes(option)
      ? picked.filter((id) => id !== option)
      : [...picked, option],
  };
}
