import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { getLocaleMessagesSync } from '@hypha-platform/i18n/messages';

const LOCALES = ['en', 'de', 'es', 'fr', 'pt', 'nl', 'no', 'mk'] as const;

const EXPECTED: Record<
  (typeof LOCALES)[number],
  { zero: string; one: string; two: string }
> = {
  en: {
    zero: '0 tasks · 0 done',
    one: '1 task · 0 done',
    two: '2 tasks · 0 done',
  },
  de: {
    zero: '0 Aufgaben · 0 erledigt',
    one: '1 Aufgabe · 0 erledigt',
    two: '2 Aufgaben · 0 erledigt',
  },
  es: {
    zero: '0 tareas · 0 hechas',
    one: '1 tarea · 0 hechas',
    two: '2 tareas · 0 hechas',
  },
  fr: {
    zero: '0 tâches · 0 terminées',
    one: '1 tâche · 0 terminées',
    two: '2 tâches · 0 terminées',
  },
  pt: {
    zero: '0 tarefas · 0 concluídas',
    one: '1 tarefa · 0 concluídas',
    two: '2 tarefas · 0 concluídas',
  },
  nl: {
    zero: '0 taken · 0 klaar',
    one: '1 taak · 0 klaar',
    two: '2 taken · 0 klaar',
  },
  no: {
    zero: '0 oppgaver · 0 ferdige',
    one: '1 oppgave · 0 ferdige',
    two: '2 oppgaver · 0 ferdige',
  },
  mk: {
    zero: '0 задачи · 0 завршени',
    one: '1 задача · 0 завршени',
    two: '2 задачи · 0 завршени',
  },
};

function filteredCount(locale: string, n: number, m: number): string {
  const { messages } = getLocaleMessagesSync(locale);
  const t = createTranslator({
    locale,
    messages,
    namespace: 'SpaceQuests',
  }) as unknown as (
    key: 'tasks.filteredCount',
    values: { n: number; m: number },
  ) => string;
  return t('tasks.filteredCount', { n, m });
}

describe('quest task board filteredCount', () => {
  it.each(LOCALES)(
    'uses singular for 1 and plural for 0 and 2+ in %s',
    (locale) => {
      const expected = EXPECTED[locale];
      expect(filteredCount(locale, 0, 0)).toBe(expected.zero);
      expect(filteredCount(locale, 1, 0)).toBe(expected.one);
      expect(filteredCount(locale, 2, 0)).toBe(expected.two);
    },
  );
});
