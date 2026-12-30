import { localiseRsvpForm, type RsvpForm } from './form';
import type { RsvpAnswers, RsvpAttendanceOption } from './types';

/** One RSVP, as the organisers of its event get it. */
export type RsvpExportRow = {
  firstName: string;
  lastName: string | null;
  email: string;
  /** Null when the guest has no Hypha profile yet. */
  profileUrl: string | null;
  member: 'new' | 'existing' | 'no profile yet';
  attendance: RsvpAttendanceOption;
  contactConsentAt: Date | null;
  participantsConsentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  lang: string;
  answers: RsvpAnswers;
  referrer: string | null;
  referrerUrl: string | null;
  rawRef: string | null;
  utm: Record<string, string> | null;
};

const UTM = ['source', 'medium', 'campaign', 'term', 'content'] as const;

/**
 * Where a cell could start a formula: at its beginning, or after a `;`, tab or line break, for a
 * spreadsheet that splits the file there. Spaces and quotes in between do not protect.
 */
const FORMULA_START =
  /(^|[;\t\r\n])((?:(?![\t\r\n])[\s"])*)(?=[=+\-@＝＋－＠])/g;

/** Guests write these texts and organisers open them, so a formula is made plain text with a `'`. */
const cell = (value: string | number | null): string =>
  `"${(typeof value === 'number'
    ? String(value)
    : (value ?? '').replace(FORMULA_START, "$1$2'")
  ).replace(/"/g, '""')}"`;

const yesNo = (consentAt: Date | null) => (consentAt ? 'yes' : 'no');

/** `2027-01-20 14:05`, which every spreadsheet reads as a date. */
const utc = (date: Date | null) =>
  date ? date.toISOString().slice(0, 16).replace('T', ' ') : null;

/**
 * Every RSVP of an event as CSV. The questions and options are in the form's default language,
 * whatever language the guest used; the other headers stay in English. A consent's header says what
 * the guest agreed to, since the file is read away from the page. It starts with a byte order mark:
 * without one, Excel breaks accents.
 */
export function rsvpExportCsv(
  form: RsvpForm,
  rows: readonly RsvpExportRow[],
): string {
  const { questions, participantsConsent } = localiseRsvpForm(
    form,
    form.defaultLang,
  );
  const answerTo = (
    question: (typeof questions)[number],
    answers: RsvpAnswers,
  ): string | number | null => {
    const answer = Object.hasOwn(answers, question.key)
      ? answers[question.key]!
      : null;
    if (answer === null || !('options' in question)) return answer as null;
    // Not a comma: the labels have commas of their own.
    return [answer]
      .flat()
      .map((id) => question.options.find((o) => o.id === id)?.label ?? id)
      .join(' | ');
  };

  const columns: [string, (row: RsvpExportRow) => string | number | null][] = [
    ['First name', (row) => row.firstName],
    ['Last name', (row) => row.lastName],
    ['Email', (row) => row.email],
    ['Hypha profile', (row) => row.profileUrl],
    ['Hypha member', (row) => row.member],
    ['Attendance', (row) => row.attendance],
    // In short, `Rsvp.consents.contact` of the page's texts.
    [
      'Agrees to emails from Hypha about events and news',
      (row) => yesNo(row.contactConsentAt),
    ],
    ['Agreed to emails on (UTC)', (row) => utc(row.contactConsentAt)],
    ...(participantsConsent
      ? ([
          [
            `Agrees to: ${participantsConsent}`,
            (row) => yesNo(row.participantsConsentAt),
          ],
          ['Agreed to share on (UTC)', (row) => utc(row.participantsConsentAt)],
        ] satisfies typeof columns)
      : []),
    ['RSVP date (UTC)', (row) => utc(row.createdAt)],
    ['Last change (UTC)', (row) => utc(row.updatedAt)],
    ['Form language', (row) => row.lang],
    ...questions.map((question): (typeof columns)[number] => [
      question.label,
      (row) => answerTo(question, row.answers),
    ]),
    ['Invited by', (row) => row.referrer],
    ['Invited by (profile)', (row) => row.referrerUrl],
    ['Ref', (row) => row.rawRef],
    ...UTM.map((key): (typeof columns)[number] => [
      `UTM ${key}`,
      (row) => row.utm?.[key] ?? null,
    ]),
  ];
  const lines = [
    columns.map(([header]) => cell(header)),
    ...rows.map((row) => columns.map(([, value]) => cell(value(row)))),
  ];
  return `\uFEFF${lines.map((line) => `${line.join(',')}\r\n`).join('')}`;
}
