'use client';

import { useEffect, useId, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  RSVP_ATTENDANCE_OPTIONS,
  type PublicRsvpEvent,
} from '@hypha-platform/core/rsvp';
import type { RsvpApi } from './rsvp-api';
import { langHref } from './rsvp-draft';
import { EmailChoice } from './rsvp-email';
import { EventDate } from './rsvp-event-date';
import { Choice, QuestionField, TextField } from './rsvp-fields';
import { RsvpSaved } from './rsvp-saved';
import { NAME_MAX } from './rsvp-values';
import { useRsvp, type RsvpAuth, type RsvpState } from './use-rsvp';

import './rsvp-form.css';

const NOTICES = new Set([
  'check_failed',
  'form_changed',
  'rsvp_closed',
  'event_ended',
  'event_not_found',
  'invalid_rsvp',
  'name_required',
  'account_lookup_failed',
  'unauthorized',
  'rate_limited',
  'network',
]);

const baseLang = (lang: string) => lang.toLowerCase().split('-')[0]!;

/** A language's name, in the language of the form. */
function languageName(lang: string, inLang: string): string {
  try {
    return new Intl.DisplayNames([inLang], { type: 'language' }).of(lang)!;
  } catch {
    return lang;
  }
}

function Notice({ rsvp }: { rsvp: RsvpState }) {
  const t = useTranslations('Rsvp');
  if (!rsvp.notice) return null;
  const { code, seconds } = rsvp.notice;
  return (
    <div
      className="rsvp-notice"
      role="alert"
      tabIndex={-1}
      data-rsvp-focus="notice"
    >
      <p>
        {t(`errors.${NOTICES.has(code) ? code : 'internal_error'}`, {
          seconds: seconds ?? 60,
        })}
      </p>
      {code === 'check_failed' ? (
        <button type="button" className="rsvp-link" onClick={rsvp.checkAgain}>
          {t('tryAgain')}
        </button>
      ) : null}
      {code === 'unauthorized' ? (
        <button
          type="button"
          className="rsvp-link"
          onClick={() => void rsvp.switchAccount()}
        >
          {t('signInAgain')}
        </button>
      ) : null}
    </div>
  );
}

function Languages({
  rsvp,
  langs,
}: {
  rsvp: RsvpState;
  langs: readonly string[];
}) {
  const t = useTranslations('Rsvp');
  const locale = useLocale();
  const { lang, availableLangs } = rsvp.event;
  const asked = langs[0];
  const missing = asked && baseLang(asked) !== baseLang(lang);
  return (
    <>
      {missing ? (
        <p className="rsvp-help" data-rsvp-lang-notice="">
          {t(availableLangs.length > 1 ? 'langMissing' : 'langOnly', {
            language: languageName(lang, locale),
          })}
        </p>
      ) : null}
      {availableLangs.length > 1 ? (
        <nav className="rsvp-langs" aria-label={t('languages')}>
          {availableLangs.map((own) => (
            <a
              key={own}
              href={langHref(own, rsvp.tracking)}
              hrefLang={own}
              lang={own}
              aria-current={own === lang ? 'true' : undefined}
            >
              {languageName(own, own)}
            </a>
          ))}
        </nav>
      ) : null}
    </>
  );
}

function Fields({ rsvp, email }: { rsvp: RsvpState; email?: string }) {
  const t = useTranslations('Rsvp');
  const group = useId();
  const { values, change, errors, event, busy, checking } = rsvp;
  const waiting = Boolean(busy) || checking;
  const signedIn = rsvp.me !== null;
  return (
    <form
      noValidate
      aria-busy={waiting}
      onSubmit={(submitted) => {
        submitted.preventDefault();
        rsvp.submit();
      }}
    >
      {/* What changes before the page has started, or while saving, would be lost. */}
      <fieldset
        className="rsvp-all"
        disabled={!rsvp.started || busy === 'saving'}
      >
        {signedIn ? (
          <p className="rsvp-help">
            {email ? t('signedInAs', { email }) : t('signedIn')}{' '}
            <button
              type="button"
              className="rsvp-link"
              disabled={waiting}
              onClick={() => void rsvp.signOut()}
            >
              {t('signOut')}
            </button>
          </p>
        ) : null}
        {rsvp.needsName ? (
          <>
            <div className="rsvp-two">
              <TextField
                label={t('firstName')}
                autoComplete="given-name"
                maxLength={NAME_MAX}
                required
                value={values.firstName}
                error={errors.firstName ? t('errors.required') : undefined}
                onChange={(firstName) => change({ firstName })}
              />
              <TextField
                label={t('lastName')}
                autoComplete="family-name"
                maxLength={NAME_MAX}
                required
                value={values.lastName}
                error={errors.lastName ? t('errors.required') : undefined}
                onChange={(lastName) => change({ lastName })}
              />
            </div>
            {!signedIn ? (
              <p className="rsvp-help">
                {t('member')}{' '}
                <button
                  type="button"
                  className="rsvp-link"
                  disabled={waiting}
                  onClick={rsvp.signIn}
                >
                  {t('signIn')}
                </button>
              </p>
            ) : null}
          </>
        ) : null}
        {/* Of a saved RSVP it is changed there, unless it was typed before we knew of it. */}
        {!rsvp.me?.registration || !values.useAccountEmail ? (
          <EmailChoice rsvp={rsvp} accountEmail={email} />
        ) : null}
        <fieldset className="rsvp-field">
          <legend>{t('attendance.label')}</legend>
          <div className="rsvp-choices">
            {RSVP_ATTENDANCE_OPTIONS.map((option) => (
              <Choice
                key={option}
                type="radio"
                name={group}
                checked={values.attendance === option}
                onChange={() => change({ attendance: option })}
              >
                {t(`attendance.${option}`)}
              </Choice>
            ))}
          </div>
        </fieldset>
        {event.questions.map((question) => (
          <QuestionField
            key={question.key}
            question={question}
            answer={values.answers[question.key]}
            invalid={rsvp.invalid.includes(question.key)}
            onChange={(answer) => {
              const answers = { ...values.answers };
              if (answer === undefined) delete answers[question.key];
              else answers[question.key] = answer;
              change({ answers });
            }}
          />
        ))}
        <div className="rsvp-consents">
          {event.participantsConsent ? (
            <label>
              <input
                type="checkbox"
                checked={values.participantsConsent}
                onChange={({ target }) =>
                  change({ participantsConsent: target.checked })
                }
              />
              <span lang={event.lang}>{event.participantsConsent}</span>
            </label>
          ) : null}
          <label>
            <input
              type="checkbox"
              checked={values.contactConsent}
              onChange={({ target }) =>
                change({ contactConsent: target.checked })
              }
            />
            <span>{t('consents.contact')}</span>
          </label>
        </div>
        <button type="submit" className="rsvp-button" disabled={waiting}>
          {waiting ? (
            <span className="rsvp-spinner" aria-hidden="true" />
          ) : null}
          {busy === 'saving'
            ? t('saving')
            : busy === 'signing-in'
            ? t('signingIn')
            : checking
            ? t('checking')
            : rsvp.editing
            ? t('saveChanges')
            : t('submit')}
        </button>
        {!rsvp.me?.hasProfile && (!signedIn || email) ? (
          <p className="rsvp-help">
            {t(signedIn ? 'createsAccount' : 'nextSignIn')}
          </p>
        ) : null}
        {rsvp.editing ? (
          <button
            type="button"
            className="rsvp-link"
            disabled={waiting}
            onClick={rsvp.cancelEdit}
          >
            {t('cancel')}
          </button>
        ) : null}
      </fieldset>
    </form>
  );
}

export type RsvpFormProps = {
  event: PublicRsvpEvent;
  /** The languages asked for, best first. */
  langs: readonly string[];
  auth: RsvpAuth;
  api: RsvpApi;
  homeUrl: string;
  supportUrl: string;
};

/**
 * The RSVP of an event, drawn from the API. It looks like the page around it through the
 * `--rsvp-*` values the page sets (listed in `rsvp-form.css`), and works without any.
 */
export function RsvpForm({ homeUrl, supportUrl, ...input }: RsvpFormProps) {
  const t = useTranslations('Rsvp');
  const rsvp = useRsvp(input);
  const root = useRef<HTMLDivElement>(null);
  const { event, view, focus } = rsvp;

  useEffect(() => {
    if (!focus || !root.current) return;
    const target =
      focus.to === 'field'
        ? '[aria-invalid="true"]'
        : `[data-rsvp-focus="${focus.to}"]`;
    root.current.querySelector<HTMLElement>(target)?.focus();
  }, [focus]);

  return (
    <div ref={root} className="rsvp" data-rsvp-view={view} lang={useLocale()}>
      {view !== 'saved' ? (
        <header>
          <h3>{event.title}</h3>
          <p className="rsvp-event">
            <EventDate event={event} />
          </p>
          <Languages rsvp={rsvp} langs={input.langs} />
        </header>
      ) : null}
      <Notice rsvp={rsvp} />
      {view === 'checking' ? (
        <p className="rsvp-panel" role="status">
          <span className="rsvp-spinner" aria-hidden="true" /> {t('checking')}
        </p>
      ) : null}
      {view === 'unavailable' ? (
        <div className="rsvp-panel">
          <p className="rsvp-panel-title">
            {t(event.state === 'ended' ? 'ended' : 'closed')}
          </p>
          {rsvp.me === null ? (
            <p>
              {t('alreadyRegistered')}{' '}
              <button type="button" className="rsvp-link" onClick={rsvp.signIn}>
                {t('signIn')}
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      {view === 'form' ? <Fields rsvp={rsvp} email={input.auth.email} /> : null}
      {view === 'saved' ? (
        <RsvpSaved
          rsvp={rsvp}
          accountEmail={input.auth.email}
          homeUrl={homeUrl}
          supportUrl={supportUrl}
        />
      ) : null}
    </div>
  );
}
