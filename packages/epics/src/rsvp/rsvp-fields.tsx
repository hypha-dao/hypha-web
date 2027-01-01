'use client';

import { useId, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type {
  LocalisedRsvpQuestion,
  RsvpAnswers,
} from '@hypha-platform/core/rsvp';

/** Above this a text answer gets a taller box. */
const ONE_LINE = 200;

export function Choice({
  type,
  name,
  checked,
  onChange,
  children,
}: {
  type: 'radio' | 'checkbox';
  name: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className="rsvp-choice">
      <input type={type} name={name} checked={checked} onChange={onChange} />
      <span>{children}</span>
    </label>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  ...input
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  autoComplete?: string;
  maxLength?: number;
  required?: boolean;
  type?: 'text' | 'email';
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="rsvp-field">
      <label htmlFor={id}>{label}</label>
      <input
        type="text"
        {...input}
        id={id}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={({ target }) => onChange(target.value)}
      />
      {error ? (
        <p id={`${id}-error`} className="rsvp-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** One question of the event's form. All of them are optional. */
export function QuestionField({
  question,
  answer,
  invalid,
  onChange,
}: {
  question: LocalisedRsvpQuestion;
  answer: RsvpAnswers[string] | undefined;
  invalid: boolean;
  onChange: (answer: RsvpAnswers[string] | undefined) => void;
}) {
  const t = useTranslations('Rsvp');
  const id = useId();
  const described =
    [question.help && `${id}-help`, invalid && `${id}-error`]
      .filter(Boolean)
      .join(' ') || undefined;
  const label = (
    <>
      {question.label} <span className="rsvp-optional">{t('optional')}</span>
    </>
  );
  const notes = (
    <>
      {question.help ? (
        <p id={`${id}-help`} className="rsvp-help">
          {question.help}
        </p>
      ) : null}
      {invalid ? (
        <p id={`${id}-error`} className="rsvp-error">
          {t('errors.answer')}
        </p>
      ) : null}
    </>
  );

  if (question.type === 'text') {
    const shared = {
      id,
      value: typeof answer === 'string' ? answer : '',
      maxLength: question.maxLength,
      'aria-describedby': described,
      'aria-invalid': invalid || undefined,
    };
    return (
      <div className="rsvp-field">
        <label htmlFor={id}>{label}</label>
        {notes}
        {question.maxLength > ONE_LINE ? (
          <textarea
            {...shared}
            rows={3}
            onChange={({ target }) => onChange(target.value)}
          />
        ) : (
          <input
            {...shared}
            type="text"
            onChange={({ target }) => onChange(target.value)}
          />
        )}
      </div>
    );
  }

  const picked = Array.isArray(answer) ? answer : [];
  return (
    <fieldset
      className="rsvp-field"
      aria-describedby={described}
      {...(invalid ? { 'data-invalid': '', tabIndex: -1 } : {})}
    >
      <legend>{label}</legend>
      {notes}
      {question.type === 'scale' ? (
        <div className="rsvp-scale">
          {Array.from(
            { length: question.max - question.min + 1 },
            (_, index) => question.min + index,
          ).map((step) => (
            <Choice
              key={step}
              type="radio"
              name={id}
              checked={answer === step}
              onChange={() => onChange(step)}
            >
              {step}
            </Choice>
          ))}
        </div>
      ) : (
        <div className="rsvp-choices">
          {question.options.map((option) => (
            <Choice
              key={option.id}
              type={question.type === 'multiple' ? 'checkbox' : 'radio'}
              name={id}
              checked={
                question.type === 'multiple'
                  ? picked.includes(option.id)
                  : answer === option.id
              }
              onChange={() =>
                onChange(
                  question.type === 'multiple'
                    ? picked.includes(option.id)
                      ? picked.filter((own) => own !== option.id)
                      : [...picked, option.id]
                    : option.id,
                )
              }
            >
              {option.label}
            </Choice>
          ))}
        </div>
      )}
      {question.type !== 'multiple' && answer !== undefined ? (
        // A radio cannot be unticked, and the answer is optional.
        <button
          type="button"
          className="rsvp-link"
          onClick={() => onChange(undefined)}
        >
          {t('clearAnswer')}
        </button>
      ) : null}
    </fieldset>
  );
}
