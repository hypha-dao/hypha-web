import { describe, expect, it } from 'vitest';
import {
  localiseRsvpForm,
  pickRsvpLang,
  rsvpFormChangeProblems,
  rsvpFormSchema,
  type RsvpForm,
} from '../form';

const base = (): RsvpForm => ({
  defaultLang: 'en',
  questions: [
    { key: 'domain', type: 'single', options: ['energy', 'care'] },
    { key: 'journey', type: 'scale', min: 0, max: 10 },
    { key: 'why', type: 'text', maxLength: 100 },
  ],
  texts: {
    en: {
      title: 'Episode',
      questions: {
        domain: {
          label: 'Domain',
          help: 'Pick one',
          options: { energy: 'Energy', care: 'Care' },
        },
        journey: { label: 'Journey' },
        why: { label: 'Why' },
      },
    },
    pt: {
      title: 'Episódio',
      questions: {
        domain: {
          label: 'Domínio',
          options: { energy: 'Energia', care: 'Cuidado' },
        },
        journey: { label: 'Percurso' },
        why: { label: 'Porquê' },
      },
    },
  },
});
const changed = (change: (form: RsvpForm) => void) => {
  const form = base();
  change(form);
  return form;
};
const messages = (form: unknown) =>
  rsvpFormSchema.safeParse(form).error?.issues.map(({ message }) => message);

describe('rsvpFormSchema', () => {
  it('accepts a complete form, also one without questions', () => {
    expect(messages(base())).toBeUndefined();
    expect(
      messages({
        defaultLang: 'en',
        questions: [],
        texts: { en: { title: 'Episode', questions: {} } },
      }),
    ).toBeUndefined();
  });

  it.each<[string, (form: RsvpForm) => void, string]>([
    ['a default without texts', (f) => (f.defaultLang = 'fr'), 'has no texts'],
    [
      'a language missing a question',
      (f) => delete f.texts.pt!.questions.why,
      'no text for why',
    ],
    [
      'a language missing an option',
      (f) => delete f.texts.pt!.questions.domain!.options!.care,
      'no text for domain.care',
    ],
    [
      'a text for a question it does not have',
      (f) => (f.texts.en!.questions.other = { label: 'Other' }),
      'unknown other',
    ],
    [
      'a repeated question',
      (f) => f.questions.push({ key: 'why', type: 'text', maxLength: 1 }),
      'repeated question why',
    ],
    [
      'a missing text whose key is an inherited name',
      (f) =>
        f.questions.push({ key: 'constructor', type: 'text', maxLength: 1 }),
      'no text for constructor',
    ],
    [
      'a participants consent in only some languages',
      (f) => (f.texts.en!.participantsConsent = 'Share my first name.'),
      'no text for participantsConsent',
    ],
    [
      'an empty participants consent',
      (f) => (f.texts.en!.participantsConsent = ' '),
      'String must contain at least 1 character(s)',
    ],
    [
      'a scale upside down',
      (f) =>
        (f.questions[1] = { key: 'journey', type: 'scale', min: 5, max: 1 }),
      'max must be above min',
    ],
  ])('refuses %s', (_name, change, message) => {
    expect(messages(changed(change))).toContain(message);
  });
});

describe('the participants consent', () => {
  const asks = changed((form) => {
    form.texts.en!.participantsConsent = 'Share my first name.';
    form.texts.pt!.participantsConsent = 'Partilhar o meu nome.';
  });

  it('is the event’s own text, in each language', () => {
    expect(messages(asks)).toBeUndefined();
    expect(localiseRsvpForm(asks, 'en').participantsConsent).toBe(
      'Share my first name.',
    );
    expect(localiseRsvpForm(asks, 'pt').participantsConsent).toBe(
      'Partilhar o meu nome.',
    );
  });

  it('is null for an event without one', () => {
    expect(localiseRsvpForm(base(), 'pt').participantsConsent).toBeNull();
  });
});

describe('rsvpFormChangeProblems', () => {
  it('allows new wording, languages, questions and options', () => {
    const next = changed((form) => {
      form.texts.en!.questions.why!.label = 'Why are you here?';
      delete form.texts.pt;
      form.questions[0] = {
        key: 'domain',
        type: 'single',
        options: ['care', 'arts', 'energy'],
      };
      form.questions[2] = { key: 'why', type: 'text', maxLength: 200 };
      form.questions.unshift({ key: 'new', type: 'text', maxLength: 5 });
    });
    expect(rsvpFormChangeProblems(base(), next)).toEqual([]);
  });

  it('keeps the participants consent guests agreed to', () => {
    const asks = (en: string, pt = 'Partilhar o meu nome.') =>
      changed((form) => {
        form.texts.en!.participantsConsent = en;
        form.texts.pt!.participantsConsent = pt;
      });
    const agreed = asks('Share my first name.');
    expect(rsvpFormChangeProblems(agreed, agreed)).toEqual([]);
    expect(
      rsvpFormChangeProblems(agreed, asks('Share my name and email.')),
    ).toEqual(['the participants consent changed in en']);
    expect(rsvpFormChangeProblems(agreed, base())).toEqual([
      'the participants consent changed in en',
      'the participants consent changed in pt',
    ]);
    const withoutPt = asks('Share my first name.');
    delete withoutPt.texts.pt;
    expect(rsvpFormChangeProblems(agreed, withoutPt)).toEqual([
      'the participants consent changed in pt',
    ]);
    // A new language is one more way to say it.
    expect(rsvpFormChangeProblems(withoutPt, agreed)).toEqual([]);
    expect(rsvpFormChangeProblems(base(), agreed)).toEqual([
      'the participants consent was added',
    ]);
  });

  it('names what would make stored answers lose their meaning', () => {
    const next = changed((form) => {
      form.questions = [
        { key: 'domain', type: 'single', options: ['care'] },
        { key: 'journey', type: 'scale', min: 0, max: 5 },
      ];
    });
    expect(rsvpFormChangeProblems(base(), next)).toEqual([
      'option domain.energy was removed',
      'question journey changed its scale',
      'question why was removed',
    ]);
    next.questions[0] = { key: 'domain', type: 'text', maxLength: 5 };
    expect(rsvpFormChangeProblems(base(), next)).toContain(
      'question domain changed type',
    );
  });

  it('does not shorten a text: a guest could no longer save the answer they gave', () => {
    const next = changed((form) => {
      form.questions[2] = { key: 'why', type: 'text', maxLength: 99 };
    });
    expect(rsvpFormChangeProblems(base(), next)).toEqual([
      'question why got a shorter limit',
    ]);
  });
});

describe('languages', () => {
  it.each([
    [['pt'], 'pt'],
    [['pt-BR'], 'pt'],
    [['fr', 'pt'], 'pt'],
    [['fr'], 'en'],
    [['constructor'], 'en'],
    [[''], 'en'],
    [[], 'en'],
  ])('for %j shows %s', (wanted, lang) => {
    expect(pickRsvpLang(base(), wanted)).toBe(lang);
  });

  it('takes another region of a wanted language before the default', () => {
    const form = changed((f) => {
      f.texts = { en: f.texts.en!, 'pt-br': f.texts.pt! };
    });
    expect(pickRsvpLang(form, ['pt'])).toBe('pt-br');
    expect(pickRsvpLang(form, ['pt-PT'])).toBe('pt-br');
    expect(pickRsvpLang(form, ['p'])).toBe('en');
  });

  it('puts the texts of one language on the shared questions', () => {
    expect(localiseRsvpForm(base(), 'pt')).toEqual({
      title: 'Episódio',
      participantsConsent: null,
      questions: [
        {
          key: 'domain',
          type: 'single',
          label: 'Domínio',
          options: [
            { id: 'energy', label: 'Energia' },
            { id: 'care', label: 'Cuidado' },
          ],
        },
        {
          key: 'journey',
          type: 'scale',
          label: 'Percurso',
          min: 0,
          max: 10,
        },
        { key: 'why', type: 'text', label: 'Porquê', maxLength: 100 },
      ],
    });
    expect(localiseRsvpForm(base(), 'en').questions[0]!.help).toBe('Pick one');
  });
});
