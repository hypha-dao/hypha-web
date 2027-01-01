'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { SavedEmail } from './rsvp-email';
import { NAME_MAX } from './rsvp-values';
import { TextField } from './rsvp-fields';
import { EventDate } from './rsvp-event-date';
import type { RsvpState } from './use-rsvp';

/** A stable part of a support message: what went wrong, never who. */
const PROFILE_FAILURES = new Set([
  'wallet_mismatch',
  'wallet_taken',
  'unauthorized',
]);

/** The last step of a new guest: their Hypha profile. The RSVP is safe whatever happens here. */
function AccountStep({
  rsvp,
  homeUrl,
  supportUrl,
}: {
  rsvp: RsvpState;
  homeUrl: string;
  supportUrl: string;
}) {
  const t = useTranslations('Rsvp');
  const step = rsvp.profile;
  const [names, setNames] = useState(
    step && 'names' in step ? step.names : { firstName: '', lastName: '' },
  );
  const [tried, setTried] = useState(false);
  if (!step) return null;

  if (step.status === 'creating') {
    return (
      <div className="rsvp-panel" role="status">
        <p className="rsvp-panel-title">
          <span className="rsvp-spinner" aria-hidden="true" />
          {t('account.creating')}
        </p>
        <p>{t('account.creatingHelp')}</p>
      </div>
    );
  }
  if (step.status === 'names') {
    const missing = (value: string) =>
      tried && !value.trim() ? t('errors.required') : undefined;
    return (
      <form
        className="rsvp-panel"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (names.firstName.trim() && names.lastName.trim())
            rsvp.finishAccount({
              firstName: names.firstName.trim(),
              lastName: names.lastName.trim(),
            });
        }}
      >
        <p className="rsvp-panel-title">{t('account.names')}</p>
        <div className="rsvp-two">
          <TextField
            label={t('firstName')}
            autoComplete="given-name"
            maxLength={NAME_MAX}
            value={names.firstName}
            error={missing(names.firstName)}
            onChange={(firstName) =>
              setNames((last) => ({ ...last, firstName }))
            }
          />
          <TextField
            label={t('lastName')}
            autoComplete="family-name"
            maxLength={NAME_MAX}
            value={names.lastName}
            error={missing(names.lastName)}
            onChange={(lastName) => setNames((last) => ({ ...last, lastName }))}
          />
        </div>
        <button type="submit" className="rsvp-button">
          {t('account.finish')}
        </button>
      </form>
    );
  }

  // Nothing went wrong and nothing is asked: the RSVP is complete without a profile.
  if (step.code === 'email_taken')
    return (
      <div className="rsvp-panel" role="status">
        <p>
          {t(
            rsvp.me?.registration?.emailStatus === 'account'
              ? 'account.emailTaken'
              : 'account.emailTakenOther',
          )}
        </p>
      </div>
    );
  if (step.code === 'email_required')
    return (
      <div className="rsvp-panel" role="status">
        <p>
          {t('account.noEmail')} <a href={homeUrl}>{t('account.open')}</a>
        </p>
      </div>
    );

  const known = PROFILE_FAILURES.has(step.code);
  return (
    <div className="rsvp-panel" role="alert">
      <p className="rsvp-panel-title">{t('account.failed')}</p>
      <p>{t(`account.errors.${known ? step.code : 'later'}`)}</p>
      <div className="rsvp-actions">
        {!known ? (
          <button
            type="button"
            className="rsvp-button"
            onClick={() => rsvp.finishAccount(step.names)}
          >
            {t('tryAgain')}
          </button>
        ) : null}
        {step.code === 'unauthorized' ? (
          <button
            type="button"
            className="rsvp-button"
            onClick={() => void rsvp.switchAccount()}
          >
            {t('signInAgain')}
          </button>
        ) : (
          <a
            className="rsvp-link"
            href={supportUrl}
            target="_blank"
            rel="noopener"
          >
            {t('support')}
          </a>
        )}
      </div>
    </div>
  );
}

/** The guest's saved RSVP: after sending it, and on every later visit. */
export function RsvpSaved({
  rsvp,
  accountEmail,
  homeUrl,
  supportUrl,
}: {
  rsvp: RsvpState;
  accountEmail?: string;
  homeUrl: string;
  supportUrl: string;
}) {
  const t = useTranslations('Rsvp');
  const { event, me, busy } = rsvp;
  const calendarId = useId();
  if (!me?.registration) return null;
  const { registration, joinUrl, calendar } = me;
  const ended = event.state === 'ended';
  const live = registration.attendance !== 'recording';

  return (
    <div className="rsvp-saved">
      <h3 tabIndex={-1} data-rsvp-focus="saved">
        {t('saved.title', { name: registration.firstName })}
      </h3>
      <p className="rsvp-event">
        <strong>{event.title}</strong>
        <EventDate event={event} />
      </p>
      <p>
        {ended ? t('ended') : t(`saved.attendance.${registration.attendance}`)}
      </p>
      {live && !ended ? (
        joinUrl ? (
          <a
            className="rsvp-button"
            href={joinUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('saved.join')}
          </a>
        ) : (
          <p className="rsvp-help">{t('saved.noLink')}</p>
        )
      ) : null}
      {!live && !ended ? (
        <button
          type="button"
          className="rsvp-button"
          disabled={Boolean(busy)}
          onClick={() => void rsvp.joinLive()}
        >
          {busy === 'saving' ? (
            <span className="rsvp-spinner" aria-hidden="true" />
          ) : null}
          {t(busy === 'saving' ? 'saving' : 'saved.joinLive')}
        </button>
      ) : null}

      {calendar && !ended ? (
        <div className="rsvp-actions" role="group" aria-labelledby={calendarId}>
          <span id={calendarId}>{t('calendar.label')}</span>
          <a
            href={calendar.googleUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('calendar.google')}
          </a>
          {/* No `download`: phones then offer to add the event instead of keeping a file. */}
          <a href={calendar.icsPath}>{t('calendar.other')}</a>
        </div>
      ) : null}

      <SavedEmail rsvp={rsvp} accountEmail={accountEmail} />

      {/* Here: the invite link from `me.inviteCode` (#3090). */}

      <AccountStep
        key={rsvp.profile?.status}
        rsvp={rsvp}
        homeUrl={homeUrl}
        supportUrl={supportUrl}
      />
      {rsvp.justCreated ? (
        <div className="rsvp-panel" role="status">
          <p className="rsvp-panel-title">{t('account.ready')}</p>
          <p>
            {t('account.readyHelp')} <a href={homeUrl}>{t('account.open')}</a>
          </p>
        </div>
      ) : null}
      <div className="rsvp-actions">
        <button
          type="button"
          className="rsvp-link"
          disabled={Boolean(busy)}
          onClick={rsvp.edit}
        >
          {t('saved.edit')}
        </button>
      </div>
    </div>
  );
}
