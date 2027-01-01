import { localiseRsvpForm, type RsvpForm } from './form';
import type { RsvpAnswers, RsvpAttendanceOption } from './types';

/** One RSVP, as the organisers of its event get it. */
export type RsvpExportRow = {
  firstName: string;
  lastName: string | null;
  /** Null until the guest proved an address. */
  email: string | null;
  emailSource: 'account' | 'confirmed' | null;
  emailConfirmedAt: Date | null;
  /** A link to another address was sent and not used. */
  emailWaiting: boolean;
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

const emailSource = (row: RsvpExportRow) =>
  row.email
    ? row.emailSource === 'confirmed'
      ? 'confirmed for this event'
      : 'account'
    : row.emailWaiting
    ? 'waiting for confirmation'
    : 'none';

/** Agreed to emails, for the address there is: not before that address was proven. */
function contactConsentAt(row: RsvpExportRow): Date | null {
  const { email, contactConsentAt: agreed, emailConfirmedAt: proven } = row;
  if (!email || !agreed) return null;
  return proven && proven > agreed ? proven : agreed;
}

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

  const perEmail = new Map<string, number>();
  for (const { email } of rows)
    if (email)
      perEmail.set(
        email.toLowerCase(),
        (perEmail.get(email.toLowerCase()) ?? 0) + 1,
      );
  /** One person with two accounts, probably. They are never merged. */
  const isShared = ({ email }: RsvpExportRow) =>
    email !== null && perEmail.get(email.toLowerCase())! > 1;

  const columns: [string, (row: RsvpExportRow) => string | number | null][] = [
    ['First name', (row) => row.firstName],
    ['Last name', (row) => row.lastName],
    ['Email', (row) => row.email],
    ['Email source', emailSource],
    ['Same email as another RSVP', (row) => (isShared(row) ? 'yes' : 'no')],
    ['Hypha profile', (row) => row.profileUrl],
    ['Hypha member', (row) => row.member],
    ['Attendance', (row) => row.attendance],
    // In short, `Rsvp.consents.contact` of the page's texts.
    [
      'Agrees to emails from Hypha about events and news',
      (row) => yesNo(contactConsentAt(row)),
    ],
    ['Agreed to emails on (UTC)', (row) => utc(contactConsentAt(row))],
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
