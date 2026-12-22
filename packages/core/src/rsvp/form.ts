import { z } from 'zod';

/**
 * The form of an RSVP event (#3086), stored with the event. One base list of questions, shared
 * by every language, and the texts of each language, written by the event's creator. Answers
 * store only the base ids, so they compare across languages.
 */

const idSchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
/** Lower case, with an optional region: `pt`, `pt-br`. */
const langSchema = z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/);
const wording = (max: number) => z.string().trim().min(1).max(max);

const optionsSchema = z.array(idSchema).min(1).max(50);

const questionSchema = z.discriminatedUnion('type', [
  z
    .object({
      key: idSchema,
      type: z.literal('text'),
      maxLength: z.number().int().min(1).max(2000),
    })
    .strict(),
  z
    .object({
      key: idSchema,
      type: z.literal('single'),
      options: optionsSchema,
    })
    .strict(),
  z
    .object({
      key: idSchema,
      type: z.literal('multiple'),
      options: optionsSchema,
    })
    .strict(),
  z
    .object({
      key: idSchema,
      type: z.literal('scale'),
      min: z.number().int(),
      max: z.number().int(),
    })
    .strict(),
]);

const questionTextsSchema = z
  .object({
    label: wording(300),
    help: wording(500).optional(),
    /** One label per option id. */
    options: z.record(wording(200)).optional(),
  })
  .strict();

const textsSchema = z
  .object({
    /** The event's title, as guests see it. */
    title: wording(200),
    questions: z.record(questionTextsSchema),
    /**
     * What the guest agrees to share with the other participants, named exactly. Without it the
     * form has no such box. Whatever participants are shown must match it.
     */
    participantsConsent: wording(300).optional(),
  })
  .strict();

export type RsvpQuestion = z.infer<typeof questionSchema>;
type RsvpFormTexts = z.infer<typeof textsSchema>;

const optionsOf = (question: RsvpQuestion): readonly string[] =>
  'options' in question ? question.options : [];

const repeated = (values: readonly string[]) =>
  values.filter((value, index) => values.indexOf(value) !== index);

/** Own keys only: a question may be called `constructor`. */
const textOf = <T>(texts: Record<string, T> | undefined, key: string) =>
  texts && Object.hasOwn(texts, key) ? texts[key] : undefined;

/** What one language is missing, or has and the base does not. */
function textProblems(
  questions: readonly RsvpQuestion[],
  texts: RsvpFormTexts,
): string[] {
  const problems: string[] = [];
  const compare = (what: string, expected: string[], found: string[]) => {
    for (const id of expected)
      if (!found.includes(id)) problems.push(`no text for ${what}${id}`);
    for (const id of found)
      if (!expected.includes(id)) problems.push(`unknown ${what}${id}`);
  };
  compare(
    '',
    questions.map((question) => question.key),
    Object.keys(texts.questions),
  );
  for (const question of questions) {
    const own = textOf(texts.questions, question.key);
    if (own)
      compare(
        `${question.key}.`,
        [...optionsOf(question)],
        Object.keys(own.options ?? {}),
      );
  }
  return problems;
}

/** Every language must be complete, so a form is always shown in one language. */
export const rsvpFormSchema = z
  .object({
    defaultLang: langSchema,
    questions: z.array(questionSchema).max(40),
    texts: z.record(langSchema, textsSchema),
  })
  .strict()
  .superRefine((form, ctx) => {
    const problem = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

    if (!textOf(form.texts, form.defaultLang))
      problem(['defaultLang'], 'has no texts');
    for (const key of repeated(form.questions.map((question) => question.key)))
      problem(['questions'], `repeated question ${key}`);
    form.questions.forEach((question, index) => {
      for (const id of repeated(optionsOf(question)))
        problem(['questions', index], `repeated option ${id}`);
      if (question.type === 'scale' && question.max <= question.min)
        problem(['questions', index], 'max must be above min');
    });
    const all = Object.entries(form.texts);
    const asksConsent = all.some(([, texts]) => texts.participantsConsent);
    for (const [lang, texts] of all)
      if (asksConsent && !texts.participantsConsent)
        problem(['texts', lang], 'no text for participantsConsent');
    for (const [lang, texts] of all)
      for (const message of textProblems(form.questions, texts))
        problem(['texts', lang], message);
  });

export type RsvpForm = z.infer<typeof rsvpFormSchema>;

/**
 * Why `next` cannot replace `current` once there are RSVPs: the stored answers would lose their
 * meaning, or be refused when a guest saves again. Wording, languages, order, longer texts, and
 * new questions or options are free. The participants consent is fixed, also whether there is one:
 * a stored consent must always be to the text the event has. A new language brings its own.
 */
export function rsvpFormChangeProblems(
  current: RsvpForm,
  next: RsvpForm,
): string[] {
  const asked = Object.entries(current.texts).filter(
    ([, texts]) => texts.participantsConsent,
  );
  const consents = asked
    .filter(
      ([lang, texts]) =>
        textOf(next.texts, lang)?.participantsConsent !==
        texts.participantsConsent,
    )
    .map(([lang]) => `the participants consent changed in ${lang}`);
  if (
    asked.length === 0 &&
    Object.values(next.texts).some((texts) => texts.participantsConsent)
  )
    consents.push('the participants consent was added');
  const questions = current.questions.flatMap((before) => {
    const after = next.questions.find(({ key }) => key === before.key);
    if (!after) return [`question ${before.key} was removed`];
    if (after.type !== before.type)
      return [`question ${before.key} changed type`];
    if (
      before.type === 'scale' &&
      after.type === 'scale' &&
      (before.min !== after.min || before.max !== after.max)
    )
      return [`question ${before.key} changed its scale`];
    if (
      before.type === 'text' &&
      after.type === 'text' &&
      after.maxLength < before.maxLength
    )
      return [`question ${before.key} got a shorter limit`];
    return optionsOf(before)
      .filter((id) => !optionsOf(after).includes(id))
      .map((id) => `option ${before.key}.${id} was removed`);
  });
  return [...questions, ...consents];
}

/**
 * The language to show: the first wanted one the form has, else its default. A region is only a
 * preference: `pt-BR` also takes `pt`, and `pt` or `pt-PT` takes `pt-br` when there is no `pt`.
 */
export function pickRsvpLang(
  form: RsvpForm,
  wanted: readonly string[],
): string {
  for (const value of wanted) {
    const lang = value.trim().toLowerCase();
    const base = lang.split('-')[0]!;
    const has = Object.keys(form.texts);
    const found =
      has.find((own) => own === lang) ??
      has.find((own) => own === base) ??
      has.find((own) => own.split('-')[0] === base);
    if (found) return found;
  }
  return form.defaultLang;
}

/** A question as the page shows it, in one language. */
export type LocalisedRsvpQuestion = {
  key: string;
  label: string;
  help?: string;
} & (
  | { type: 'text'; maxLength: number }
  | { type: 'single' | 'multiple'; options: { id: string; label: string }[] }
  | { type: 'scale'; min: number; max: number }
);

/** `lang` must come from `pickRsvpLang`. */
export function localiseRsvpForm(
  form: RsvpForm,
  lang: string,
): {
  title: string;
  questions: LocalisedRsvpQuestion[];
  participantsConsent: string | null;
} {
  const texts = form.texts[lang]!;
  return {
    title: texts.title,
    participantsConsent: texts.participantsConsent ?? null,
    questions: form.questions.map((question): LocalisedRsvpQuestion => {
      const own = texts.questions[question.key]!;
      const shared = {
        key: question.key,
        label: own.label,
        ...(own.help ? { help: own.help } : {}),
      };
      switch (question.type) {
        case 'text':
          return { ...shared, type: 'text', maxLength: question.maxLength };
        case 'scale':
          return {
            ...shared,
            type: 'scale',
            min: question.min,
            max: question.max,
          };
        default:
          return {
            ...shared,
            type: question.type,
            options: question.options.map((id) => ({
              id,
              label: own.options![id]!,
            })),
          };
      }
    }),
  };
}
