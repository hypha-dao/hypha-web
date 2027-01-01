import { describe, expect, it } from 'vitest';
import { rsvpExportCsv, type RsvpExportRow } from '../export-csv';
import type { RsvpForm } from '../form';

const text = (label: string) => ({
  title: 'Episode',
  participantsConsent: `${label} share my first name.`,
  questions: {
    topics: {
      label: `${label} topics`,
      options: { music: `${label} music, live`, food: `${label} food` },
    },
    why: { label: `${label} why` },
    level: { label: `${label} level` },
  },
});
const formIn = (defaultLang: string): RsvpForm => ({
  defaultLang,
  questions: [
    { key: 'topics', type: 'multiple', options: ['music', 'food'] },
    { key: 'why', type: 'text', maxLength: 500 },
    { key: 'level', type: 'scale', min: -5, max: 5 },
  ],
  texts: { [defaultLang]: text(defaultLang), en: text('English') },
});

const guest: RsvpExportRow = {
  firstName: 'Ada',
  lastName: null,
  email: 'ada@example.test',
  emailSource: 'account',
  emailConfirmedAt: null,
  emailWaiting: false,
  profileUrl: null,
  member: 'no profile yet',
  attendance: 'live',
  contactConsentAt: null,
  participantsConsentAt: new Date('2027-01-10T09:30:00Z'),
  createdAt: new Date('2027-01-10T09:30:00Z'),
  updatedAt: new Date('2027-01-11T23:59:00Z'),
  lang: 'pt',
  answers: {},
  referrer: null,
  referrerUrl: null,
  rawRef: null,
  utm: null,
};

/** Reads the file back as a spreadsheet does. */
function parse(csv: string): string[][] {
  const rows: string[][] = [[]];
  for (const [, quoted, end] of csv
    .slice(1)
    .matchAll(/"((?:[^"]|"")*)"(,|\r\n)/g)) {
    rows.at(-1)!.push(quoted!.replace(/""/g, '"'));
    if (end !== ',') rows.push([]);
  }
  return rows.slice(0, -1);
}
const read = (over: Partial<RsvpExportRow> = {}, form = formIn('en')) => {
  const [headers, values] = parse(rsvpExportCsv(form, [{ ...guest, ...over }]));
  return Object.fromEntries(headers!.map((name, i) => [name, values![i]]));
};
const why = (answer: string) => read({ answers: { why: answer } });

describe('rsvpExportCsv', () => {
  it('has every column, in order', () => {
    expect(read()).toEqual({
      'First name': 'Ada',
      'Last name': '',
      Email: 'ada@example.test',
      'Email source': 'account',
      'Same email as another RSVP': 'no',
      'Hypha profile': '',
      'Hypha member': 'no profile yet',
      Attendance: 'live',
      'Agrees to emails from Hypha about events and news': 'no',
      'Agreed to emails on (UTC)': '',
      'Agrees to: English share my first name.': 'yes',
      'Agreed to share on (UTC)': '2027-01-10 09:30',
      'RSVP date (UTC)': '2027-01-10 09:30',
      'Last change (UTC)': '2027-01-11 23:59',
      'Form language': 'pt',
      'English topics': '',
      'English why': '',
      'English level': '',
      'Invited by': '',
      'Invited by (profile)': '',
      Ref: '',
      'UTM source': '',
      'UTM medium': '',
      'UTM campaign': '',
      'UTM term': '',
      'UTM content': '',
    });
  });

  it.each([
    [{ emailSource: 'confirmed' as const }, 'confirmed for this event'],
    [
      { email: null, emailSource: null, emailWaiting: true },
      'waiting for confirmation',
    ],
    [{ email: null, emailSource: null }, 'none'],
  ])('says where the email comes from: %j', (over, source) => {
    expect(read(over)).toMatchObject({
      Email: 'email' in over ? '' : 'ada@example.test',
      'Email source': source,
    });
  });

  it('marks RSVPs with the same email, and never those without one', () => {
    const emails = [
      'a@example.test',
      'A@example.test',
      'b@example.test',
      null,
      null,
    ];
    const [, ...rows] = parse(
      rsvpExportCsv(
        formIn('en'),
        emails.map((email) => ({ ...guest, email })),
      ),
    );
    expect(rows.map((cells) => cells[4])).toEqual([
      'yes',
      'yes',
      'no',
      'no',
      'no',
    ]);
  });

  it('counts the agreement to emails only from when the address was proven', () => {
    const agreed = new Date('2027-01-10T09:30:00Z');
    const later = new Date('2027-01-12T08:00:00Z');
    const consent = (over: Partial<RsvpExportRow>) => {
      const row = read({ contactConsentAt: agreed, ...over });
      return [
        row['Agrees to emails from Hypha about events and news'],
        row['Agreed to emails on (UTC)'],
      ];
    };
    expect(consent({})).toEqual(['yes', '2027-01-10 09:30']);
    expect(consent({ emailConfirmedAt: later })).toEqual([
      'yes',
      '2027-01-12 08:00',
    ]);
    expect(consent({ email: null, emailWaiting: true })).toEqual(['no', '']);
  });

  it('has no column for a consent the event does not ask for', () => {
    const form = formIn('en');
    delete form.texts.en!.participantsConsent;
    expect(
      Object.keys(read({}, form)).filter((name) => /^Agree/.test(name)),
    ).toEqual([
      'Agrees to emails from Hypha about events and news',
      'Agreed to emails on (UTC)',
    ]);
  });

  it('gives where the guest came from', () => {
    expect(
      read({
        referrer: 'bob',
        referrerUrl: 'https://app.example.test/en/profile/bob',
        rawRef: 'bob-2',
        utm: { source: 'newsletter', content: 'top' },
      }),
    ).toMatchObject({
      'Invited by': 'bob',
      'Invited by (profile)': 'https://app.example.test/en/profile/bob',
      Ref: 'bob-2',
      'UTM source': 'newsletter',
      'UTM medium': '',
      'UTM content': 'top',
    });
  });

  it.each(['en', 'pt', 'es', 'fr', 'de', 'mk', 'nl', 'no'])(
    'names questions and options in the default language: %s',
    (lang) => {
      const row = read(
        { answers: { topics: ['music', 'food'], why: 'Olá', level: -3 } },
        formIn(lang),
      );
      const label = lang === 'en' ? 'English' : lang;
      expect(row).toMatchObject({
        [`${label} topics`]: `${label} music, live | ${label} food`,
        [`${label} why`]: 'Olá',
        [`${label} level`]: '-3',
      });
    },
  );

  it('keeps the id of an option it has no label for', () => {
    expect(read({ answers: { topics: ['gone'] } })['English topics']).toBe(
      'gone',
    );
  });

  it.each([
    ['=1+1', "'=1+1"],
    ['+1', "'+1"],
    ['-1', "'-1"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['＝1+1', "'＝1+1"],
    ['  =1', "  '=1"],
    ['"=1"', '"\'=1"'],
    ['\t=1', "\t'=1"],
    ['hello;=1', "hello;'=1"],
    ['hello; "=1"', 'hello; "\'=1"'],
    ['hello\n=1', "hello\n'=1"],
    ['hello\r\n=1', "hello\r\n'=1"],
  ])('makes a formula plain text: %j', (typed, exported) => {
    expect(why(typed)['English why']).toBe(exported);
  });

  it('protects every text a guest or a link can set', () => {
    const row = read({
      firstName: '=1',
      lastName: '=1',
      email: '=1@example.test',
      rawRef: '=1',
      referrer: '=1',
      utm: { source: '=1' },
    });
    for (const name of [
      'First name',
      'Last name',
      'Email',
      'Ref',
      'Invited by',
      'UTM source',
    ])
      expect(row[name]).toMatch(/^'=1/);
  });

  it.each(['1 + 1 = 2', 'a-b', 'She said "yes", twice\nand left', 'a, b; c'])(
    'leaves other text as it was: %j',
    (typed) => {
      expect(why(typed)['English why']).toBe(typed);
    },
  );

  it('is only the headers without RSVPs, and starts with the mark Excel needs', () => {
    const csv = rsvpExportCsv(formIn('en'), []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(parse(csv)).toHaveLength(1);
  });
});
