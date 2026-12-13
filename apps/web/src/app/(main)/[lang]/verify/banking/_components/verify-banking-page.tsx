'use client';

import { FC, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Button, Container } from '@hypha-platform/ui';

type ErrorReason =
  | 'expired'
  | 'invalid'
  | 'terms_invalid'
  | 'email_in_use'
  | 'generic';

type TermsLinkResult =
  | { url: string }
  /** The onboarding was completed meanwhile (for example in another tab). */
  | { done: true }
  | { reason: ErrorReason };

type PageState =
  | { status: 'checking' }
  | { status: 'redirecting'; ownerLabel: string; termsUrl: string | null }
  | { status: 'completing' }
  | { status: 'done'; ownerLabel: string }
  | { status: 'error'; reason: ErrorReason };

type VerifyBankingPageProps = {
  token: string | null;
  /** Appended by Bridge when the contact returns from the terms page. */
  signedAgreementId: string | null;
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
  });
  return (await res.json().catch(() => ({}))) as T;
}

/**
 * Public page (#2288, #2903) — no Privy auth: the token in the URL is the authorization (D4).
 *
 * 1. Opened from the confirmation email: the token is checked, then the contact is taken to a
 *    freshly requested Bridge terms page (the token rides in its `redirect_uri`).
 * 2. Back from Bridge with `signed_agreement_id`: the Bridge customer is created and a tick is
 *    shown. Revisiting the link shows the tick again.
 *
 * Everything is reported inline; this page never redirects to the banking page.
 */
export const VerifyBankingPage: FC<VerifyBankingPageProps> = ({
  token,
  signedAgreementId,
}) => {
  const t = useTranslations('VerifyBanking');
  const lang = useLocale();
  const [state, setState] = useState<PageState>({ status: 'checking' });
  // React strict mode runs effects twice in development: one pass only, so a single-use terms
  // link is not requested twice.
  const started = useRef(false);
  // False once the contact has left the page: a request still in flight must not redirect them,
  // rewrite the address bar or update state. Strict mode's remount sets it back to true, so the
  // single run guarded by `started` can still finish.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const update = (next: PageState) => {
    if (mounted.current) setState(next);
  };

  const requestTermsLink = async (): Promise<TermsLinkResult> => {
    const body = await postJson<{
      ok?: boolean;
      url?: string;
      reason?: 'expired' | 'invalid' | 'already_done';
    }>('/api/v1/banking/terms-link', { token, lang });
    if (body.ok && body.url) return { url: body.url };
    if (body.reason === 'already_done') return { done: true };
    return { reason: body.reason ?? 'generic' };
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    if (!token) {
      update({ status: 'error', reason: 'invalid' });
      return;
    }

    (async () => {
      try {
        if (signedAgreementId) {
          update({ status: 'completing' });
          const body = await postJson<{
            ok?: boolean;
            reason?: 'expired' | 'invalid' | 'terms_invalid' | 'email_in_use';
            ownerLabel?: string;
          }>('/api/v1/banking/token-confirmation', {
            action: 'complete',
            token,
            signedAgreementId,
          });

          if (!mounted.current) return;
          if (body.ok) {
            // Drop the single-use agreement id from the address bar so a reload or a shared screen
            // does not carry it; the token alone shows the tick again.
            window.history.replaceState(
              null,
              '',
              `${window.location.pathname}?token=${encodeURIComponent(token)}`,
            );
            update({ status: 'done', ownerLabel: body.ownerLabel ?? '' });
            return;
          }
          update({ status: 'error', reason: body.reason ?? 'generic' });
          return;
        }

        const checked = await postJson<{
          ok?: boolean;
          state?: 'needs_terms' | 'already_done';
          reason?: 'expired' | 'invalid';
          ownerLabel?: string;
        }>('/api/v1/banking/token-confirmation', { token });

        if (!checked.ok) {
          update({ status: 'error', reason: checked.reason ?? 'generic' });
          return;
        }

        const ownerLabel = checked.ownerLabel ?? '';
        if (checked.state === 'already_done') {
          update({ status: 'done', ownerLabel });
          return;
        }

        const terms = await requestTermsLink();
        if (!mounted.current) return;
        if ('done' in terms) {
          update({ status: 'done', ownerLabel });
          return;
        }
        if ('reason' in terms) {
          update({ status: 'error', reason: terms.reason });
          return;
        }
        update({ status: 'redirecting', ownerLabel, termsUrl: terms.url });
        window.location.assign(terms.url);
      } catch {
        update({ status: 'error', reason: 'generic' });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, signedAgreementId]);

  const retryTerms = async () => {
    update({ status: 'checking' });
    try {
      const terms = await requestTermsLink();
      if (!mounted.current) return;
      if ('done' in terms) {
        // The tick names the owner, which only the token check returns.
        const checked = await postJson<{ ownerLabel?: string }>(
          '/api/v1/banking/token-confirmation',
          { token },
        );
        update({ status: 'done', ownerLabel: checked.ownerLabel ?? '' });
        return;
      }
      if ('reason' in terms) {
        update({ status: 'error', reason: terms.reason });
        return;
      }
      window.location.assign(terms.url);
    } catch {
      update({ status: 'error', reason: 'generic' });
    }
  };

  const errorCopy: Record<ErrorReason, { title: string; description: string }> =
    {
      expired: {
        title: t('errorExpiredTitle'),
        description: t('errorExpiredDescription'),
      },
      invalid: {
        title: t('errorInvalidTitle'),
        description: t('errorInvalidDescription'),
      },
      terms_invalid: {
        title: t('errorTermsTitle'),
        description: t('errorTermsDescription'),
      },
      email_in_use: {
        title: t('errorEmailInUseTitle'),
        description: t('errorEmailInUseDescription'),
      },
      generic: {
        title: t('errorGenericTitle'),
        description: t('errorGenericDescription'),
      },
    };

  return (
    <Container className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-16 text-center">
      {state.status === 'checking' ? (
        <>
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
          <p className="text-3 font-semibold text-foreground">
            {t('loadingTitle')}
          </p>
          <p className="max-w-md text-2 text-muted-foreground">
            {t('loadingDescription')}
          </p>
        </>
      ) : state.status === 'redirecting' ? (
        <>
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
          <p className="text-3 font-semibold text-foreground">
            {t('termsTitle')}
          </p>
          <p className="max-w-md text-2 text-muted-foreground">
            {t('termsDescription', { ownerLabel: state.ownerLabel })}
          </p>
          {state.termsUrl ? (
            <Button
              type="button"
              colorVariant="accent"
              onClick={() => window.location.assign(state.termsUrl as string)}
            >
              {t('termsButton')}
            </Button>
          ) : null}
        </>
      ) : state.status === 'completing' ? (
        <>
          <Loader2 className="h-10 w-10 animate-spin text-muted-foreground" />
          <p className="text-3 font-semibold text-foreground">
            {t('completingTitle')}
          </p>
          <p className="max-w-md text-2 text-muted-foreground">
            {t('completingDescription')}
          </p>
        </>
      ) : state.status === 'done' ? (
        <>
          <CheckCircle2 className="h-10 w-10 text-success-9" />
          <p className="text-3 font-semibold text-foreground">
            {t('successTitle')}
          </p>
          <p className="max-w-md text-2 text-muted-foreground">
            {t('successDescription', { ownerLabel: state.ownerLabel })}
          </p>
        </>
      ) : (
        <>
          <XCircle className="h-10 w-10 text-destructive" />
          <p className="text-3 font-semibold text-foreground">
            {errorCopy[state.reason].title}
          </p>
          <p className="max-w-md text-2 text-muted-foreground">
            {errorCopy[state.reason].description}
          </p>
          {state.reason === 'terms_invalid' ? (
            <Button
              type="button"
              colorVariant="accent"
              onClick={() => void retryTerms()}
            >
              {t('errorTermsButton')}
            </Button>
          ) : null}
        </>
      )}
    </Container>
  );
};
