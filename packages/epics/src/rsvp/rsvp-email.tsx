'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { TextField } from './rsvp-fields';
import { looksLikeEmail } from './rsvp-values';
import type { RsvpState } from './use-rsvp';

const EMAIL_MAX = 254;

/** On the form: where the event emails go. The sign-in's address needs no link to confirm it. */
export function EmailChoice({
  rsvp,
  accountEmail,
}: {
  rsvp: RsvpState;
  accountEmail?: string;
}) {
  const t = useTranslations('Rsvp');
  const { values, errors, change } = rsvp;
  const signedIn = rsvp.me !== null;
  const hasNone = signedIn && !accountEmail;
  const own = values.useAccountEmail && !hasNone;
  return (
    <div>
      <TextField
        type="email"
        label={t('emailChoice.label')}
        autoComplete="email"
        maxLength={EMAIL_MAX}
        disabled={own}
        value={own ? (signedIn && accountEmail) || '' : values.email}
        error={errors.email ? t('emailChoice.invalid') : undefined}
        onChange={(email) => change({ email, useAccountEmail: false })}
      />
      {hasNone ? null : (
        <label className="rsvp-check">
          <input
            type="checkbox"
            checked={values.useAccountEmail}
            onChange={({ target }) =>
              change({ useAccountEmail: target.checked })
            }
          />
          <span>{t('emailChoice.useAccount')}</span>
        </label>
      )}
      {own && signedIn ? null : (
        <p className="rsvp-help">
          {t(
            hasNone
              ? 'emailChoice.noAccountEmail'
              : own
              ? 'emailChoice.signedOut'
              : 'emailChoice.linkHelp',
          )}
        </p>
      )}
    </div>
  );
}

const PROBLEMS = new Set([
  'invalid_email',
  'email_link_too_soon',
  'email_link_limit',
  'email_link_max',
  'email_link_not_sent',
]);
const SHARED_PROBLEMS = new Set([
  'account_lookup_failed',
  'unauthorized',
  'rate_limited',
  'network',
]);

/** On the saved RSVP: where the event emails go, or what is missing for them to be sent. */
export function SavedEmail({
  rsvp,
  accountEmail,
}: {
  rsvp: RsvpState;
  accountEmail?: string;
}) {
  const t = useTranslations('Rsvp');
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [invalid, setInvalid] = useState(false);
  const { me, busy, linkSentTo, emailProblem } = rsvp;
  if (!me?.registration) return null;
  const { emailStatus: status, email: current, attendance } = me.registration;

  const send = (address: string) => {
    const typed = address.trim();
    setInvalid(!looksLikeEmail(typed));
    if (!looksLikeEmail(typed)) return;
    setOpen(false);
    rsvp.setEmail({ email: typed });
  };
  const problem = emailProblem ? (
    <p className="rsvp-error" role="alert">
      {PROBLEMS.has(emailProblem.code)
        ? t(`savedEmail.errors.${emailProblem.code}`)
        : t(
            `errors.${
              SHARED_PROBLEMS.has(emailProblem.code)
                ? emailProblem.code
                : 'internal_error'
            }`,
            { seconds: emailProblem.seconds ?? 60 },
          )}
    </p>
  ) : null;

  if (current && !open)
    return (
      <div data-rsvp-email={status}>
        <p className="rsvp-help">
          {t('savedEmail.sentTo', { email: current })}{' '}
          <button
            type="button"
            className="rsvp-link"
            disabled={Boolean(busy)}
            onClick={() => setOpen(true)}
          >
            {t('savedEmail.change')}
          </button>
        </p>
        {problem}
      </div>
    );

  const waiting = status === 'waiting' && !open;
  return (
    <form
      className="rsvp-panel"
      data-rsvp-email={status}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        send(email);
      }}
    >
      <p className="rsvp-panel-title">
        {t(waiting ? 'savedEmail.waitingTitle' : 'savedEmail.title')}
      </p>
      <p role="status">
        {waiting
          ? linkSentTo
            ? t('savedEmail.waiting', { email: linkSentTo })
            : t('savedEmail.waitingUnknown')
          : t(status === 'expired' ? 'savedEmail.expired' : 'savedEmail.help')}
        {!current && attendance !== 'live'
          ? ` ${t('savedEmail.recording')}`
          : null}
      </p>
      {waiting ? null : (
        <TextField
          type="email"
          label={t('emailChoice.label')}
          autoComplete="email"
          maxLength={EMAIL_MAX}
          disabled={Boolean(busy)}
          value={email}
          error={invalid ? t('emailChoice.invalid') : undefined}
          onChange={(typed) => {
            setInvalid(false);
            setEmail(typed);
          }}
        />
      )}
      {problem}
      <div className="rsvp-actions">
        {waiting ? (
          <>
            {linkSentTo ? (
              <button
                type="button"
                className="rsvp-link"
                disabled={Boolean(busy)}
                onClick={() => send(linkSentTo)}
              >
                {t('savedEmail.again')}
              </button>
            ) : null}
            <button
              type="button"
              className="rsvp-link"
              disabled={Boolean(busy)}
              onClick={() => setOpen(true)}
            >
              {t(linkSentTo ? 'savedEmail.another' : 'savedEmail.newLink')}
            </button>
          </>
        ) : (
          <button
            type="submit"
            className="rsvp-button"
            disabled={Boolean(busy)}
          >
            {t('savedEmail.send')}
          </button>
        )}
        {accountEmail && status !== 'account' ? (
          <button
            type="button"
            className="rsvp-link"
            disabled={Boolean(busy)}
            onClick={() => {
              setOpen(false);
              rsvp.setEmail({ use: 'account' });
            }}
          >
            {t('savedEmail.useAccount', { email: accountEmail })}
          </button>
        ) : null}
        {open ? (
          <button
            type="button"
            className="rsvp-link"
            onClick={() => {
              setInvalid(false);
              setOpen(false);
            }}
          >
            {t('cancel')}
          </button>
        ) : null}
      </div>
    </form>
  );
}
