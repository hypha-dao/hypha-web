'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@hypha-platform/ui';
import { useAuthentication } from '@hypha-platform/authentication';
import type {
  ChainCall,
  OperationSigner,
  OperationSummary,
  SignerHandle,
  SignerKind,
} from '@hypha-platform/core/client';
import { AuthCard, AuthFrame, AuthTitle } from '../../_lib/frame';
import { ClientMark } from '../../_lib/client-identity';
import { Info, InfoPoints } from '../../_lib/info';
import { usePrivySmartWalletSigner } from './privy-signer';
import { SwitchAccount } from './switch-account';
import { failureKey } from './failure-key';

/** What the server's view gives the page (`ApprovalView`), as plain JSON. */
export type ApproveView = {
  operationId: string;
  channelSlug: string;
  appName: string;
  appOrigins: string[];
  status: string;
  summary: OperationSummary;
  expiresAt: string | null;
  appAllowed: boolean;
  signer: SignerKind | null;
  walletUnavailable: boolean;
  result: { spaceSlug: string; web3SpaceId: number } | null;
  error: { code: string; message: string } | null;
};

type Phase =
  | 'review'
  | 'approving'
  | 'signing'
  | 'waiting'
  /** Sent, its time is over, and it has not been compared with the chain since. */
  | 'unchecked'
  /** Opened on an operation that is being signed elsewhere (another tab, or before a reload). */
  | 'elsewhere'
  | 'done'
  | 'cancelled'
  | 'unknown'
  | 'unrecorded'
  | 'failed'
  | 'refused';

/** The message an app's window receives: a hint to read the operation, never the result itself. */
export const OPERATION_MESSAGE_TYPE = 'hypha:operation';
export const OPERATION_MESSAGE_VERSION = 1;

/** Posts the operation's id and status to the app that opened the page, on its registered origins only. */
function tellApp(view: ApproveView, status: string) {
  const target = window.opener as Window | null;
  if (!target) return;
  for (const origin of view.appOrigins) {
    try {
      target.postMessage(
        {
          type: OPERATION_MESSAGE_TYPE,
          version: OPERATION_MESSAGE_VERSION,
          operationId: view.operationId,
          status,
        },
        origin,
      );
    } catch {
      /* a malformed origin: skipped */
    }
  }
}

/** The page's signer for the kind the server chose. One kind today. */
function useSigner(kind: SignerKind | null): OperationSigner | null {
  const privy = usePrivySmartWalletSigner();
  return kind === 'privy-smart-wallet' ? privy : null;
}

/** After cancel or success a popup closes itself, once the person has read the outcome. */
const AUTO_CLOSE_MS = 3_000;

/** Copy key of an operation type (`space.create` -> `operations.spaceCreate`). */
function operationKey(type: string) {
  return `operations.${type.replace(/\.(\w)/g, (_, c: string) =>
    c.toUpperCase(),
  )}`;
}

/** Statuses that never change again. */
const FINAL_STATUSES = ['confirmed', 'rejected', 'failed', 'expired'];

/** How often a waiting page reads the operation again: often at first, then less. */
const POLL_FAST_MS = 4_000;
const POLL_SLOW_MS = 15_000;
const FAST_POLLS = 15;
/** Then it stops and says so; the app and a reload still finish the operation. */
const POLL_LIMIT_MS = 12 * 60_000;

/**
 * The wallet's hash is kept in this browser until Hypha has it, so a page closed or cut off in
 * between can hand it over when it is opened again. Nothing is ever sent again.
 */
const hashKey = (operationId: string) => `hypha:approve:${operationId}`;
const keptHash = {
  get(operationId: string): string | null {
    try {
      return window.localStorage.getItem(hashKey(operationId));
    } catch {
      return null;
    }
  },
  set(operationId: string, hash: string) {
    try {
      window.localStorage.setItem(hashKey(operationId), hash);
    } catch {
      /* storage blocked: the page still reports it now */
    }
  },
  clear(operationId: string) {
    try {
      window.localStorage.removeItem(hashKey(operationId));
    } catch {
      /* storage blocked */
    }
  },
};

export function ApproveClient({
  view: initial,
  personName,
}: {
  view: ApproveView;
  personName: string;
}) {
  const t = useTranslations('AuthServer.operation');
  const { isAuthenticated, isLoading, openLoginModal, getAccessToken } =
    useAuthentication();
  const [view, setView] = React.useState(initial);
  const [phase, setPhase] = React.useState<Phase>(() => phaseOf(initial));
  const [notice, setNotice] = React.useState<string | null>(null);
  const [otherWallet, setOtherWallet] = React.useState(false);
  const signer = useSigner(view.signer);
  const busy = React.useRef(false);
  /** The end was seen: a slower, older answer must not replace it. */
  const ended = React.useRef(false);
  const told = React.useRef<string | null>(null);
  /** Tells the app a status once, and nothing after the end. */
  const tell = React.useCallback((of: ApproveView, status: string) => {
    if (ended.current || told.current === status) return;
    told.current = status;
    if (FINAL_STATUSES.includes(status)) ended.current = true;
    tellApp(of, status);
  }, []);

  const step = React.useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(
        `/auth/approve/${encodeURIComponent(
          view.channelSlug,
        )}/${encodeURIComponent(view.operationId)}/steps`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify(body),
        },
      );
      const parsed = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      return { ok: res.ok, status: res.status, body: parsed };
    },
    [view.channelSlug, view.operationId],
  );

  // A page opened again on a finished operation tells the app once.
  React.useEffect(() => {
    if ([...FINAL_STATUSES, 'unknown'].includes(initial.status))
      tell(initial, initial.status);
  }, [initial, tell]);

  // While it waits, the page reads the operation again: the chain may be ahead of the server, or the
  // person may be signing in another tab. `unknown` is not an end: a late hash still moves it on.
  const phaseNow = React.useRef(phase);
  phaseNow.current = phase;
  const watching = [
    'waiting',
    'unchecked',
    'elsewhere',
    'unknown',
    'unrecorded',
  ].includes(phase);
  React.useEffect(() => {
    if (!watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const startedAt = Date.now();
    const poll = async (count: number) => {
      const r = await step({ step: 'status' }).catch(() => null);
      if (stopped || ended.current) return;
      const next = r?.ok ? (r.body.view as ApproveView | undefined) : undefined;
      const reads = next ? phaseOf(next) : null;
      if (reads === 'waiting' || reads === 'unchecked') setPhase(reads);
      else if (next?.status === 'unknown') {
        setPhase((now) => (now === 'unrecorded' ? now : 'unknown'));
        tell(next, next.status);
      } else if (next && next.status !== 'signing') {
        setNotice(null);
        setView(next);
        setPhase(phaseOf(next));
        tell(next, next.status);
        return;
      }
      if (Date.now() - startedAt > POLL_LIMIT_MS) {
        // Only where the wallet sent it: an unsent or unknown one keeps its own message.
        if (phaseNow.current === 'waiting') setNotice(t('lostTrack'));
        return;
      }
      schedule(count + 1);
    };
    const schedule = (count: number) => {
      timer = setTimeout(
        () => void poll(count),
        count < FAST_POLLS ? POLL_FAST_MS : POLL_SLOW_MS,
      );
    };
    schedule(0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [watching, step, t, tell]);

  /** Saves the hash, retrying a lost request: it must reach the server before anything waits. */
  const saveHash = React.useCallback(
    async (hash: string) => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await step({
            step: 'user_operation',
            userOpHash: hash,
          });
          if (r.ok || r.status === 400 || r.status === 409)
            keptHash.clear(view.operationId);
          if (r.ok) return true;
          if (r.status < 500) return false;
        } catch {
          /* network: try again */
        }
        await new Promise((resolve) =>
          setTimeout(resolve, 1_000 * (attempt + 1)),
        );
      }
      return false;
    },
    [step, view.operationId],
  );

  // Opened again with a hash Hypha never got: hand it over, then follow the operation.
  React.useEffect(() => {
    if (initial.status !== 'signing' && initial.status !== 'unknown') return;
    const hash = keptHash.get(initial.operationId);
    if (!hash) return;
    void saveHash(hash).then((saved) => {
      if (saved && !ended.current) setPhase('waiting');
    });
  }, [initial, saveHash]);

  /**
   * Nothing will sign it any more. The app hears `unknown` only once the server reads it so: if
   * this report fails, the page keeps reading and passes on what the server says.
   */
  const closeUnsent = async () => {
    const r = await step({ step: 'wallet_error' }).catch(() => null);
    setPhase('unknown');
    if (r?.ok) tell(view, 'unknown');
  };

  /**
   * The answer to `approve` was lost, so the wallet was never asked. If the server did claim it,
   * nothing can sign it any more: it is closed, and reads `unknown`. Else it can be tried again.
   */
  const approveLost = async () => {
    const r = await step({ step: 'status' }).catch(() => null);
    const now = r?.ok ? (r.body.view as ApproveView | undefined) : undefined;
    if (now?.status === 'signing') {
      await closeUnsent();
      return;
    }
    if (now && now.status !== 'pending') {
      // It ended meanwhile (expired, cancelled in another tab): show that, not Approve.
      setView(now);
      setPhase(phaseOf(now));
      tell(now, now.status);
      return;
    }
    setNotice(t('refused.failed'));
    setPhase('review');
  };

  const approve = async () => {
    if (busy.current) return;
    // The wallet session can be over while this page's is not: sign in to the wallet first.
    if (!isAuthenticated) {
      openLoginModal();
      return;
    }
    if (!signer) return;
    busy.current = true;
    setNotice(null);
    setOtherWallet(false);
    setPhase('approving');
    try {
      const proof = await getAccessToken().catch(() => null);
      if (!proof) {
        setNotice(t('refused.signedOut'));
        setPhase('review');
        return;
      }
      let r: Awaited<ReturnType<typeof step>>;
      try {
        r = await step({ step: 'approve', signerProof: proof });
      } catch {
        await approveLost();
        return;
      }
      if (!r.ok) {
        const code = String(r.body.code ?? '');
        setNotice(t(refusalKey(code)));
        setOtherWallet(code === 'signer_mismatch');
        setPhase(code === 'not_pending' ? 'refused' : 'review');
        return;
      }
      const call = r.body.call as ChainCall;
      // From here the operation is `signing`: it is never retried, and a failure reads `unknown`.
      setPhase('signing');
      let handle: SignerHandle;
      try {
        handle = await signer.send(call);
      } catch (error) {
        // Kept in the person's own console: what the wallet said, for support.
        console.error('[approve] the wallet did not send', error);
        await closeUnsent();
        return;
      }
      keptHash.set(view.operationId, handle.hash);
      setPhase('waiting');
      if (!(await saveHash(handle.hash))) {
        if (ended.current) return;
        // Sent, but its hash never reached Hypha: nothing can confirm it until it does.
        setPhase('unrecorded');
        return;
      }
      if (ended.current) return;
      tell(view, 'submitted');
      const { txHash } = await signer.wait(handle);
      const done = await step({ step: 'transaction', txHash });
      if (ended.current) return;
      const next = (done.body.view as ApproveView | undefined) ?? null;
      if (!next) {
        // Refused (signed out, source down): the hash is saved, so the next read confirms it.
        setNotice(t('lostTrack'));
        return;
      }
      // Not settled yet: polling goes on, or already said that it stopped.
      if (next.status === 'submitted') return;
      setNotice(null);
      setView(next);
      setPhase(phaseOf(next));
      tell(next, next.status);
    } catch {
      if (ended.current) return;
      // Sent, but the page lost track of it: the server finishes it from the chain when the app
      // or this page reads it again.
      setNotice(t('lostTrack'));
    } finally {
      busy.current = false;
    }
  };

  const cancel = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await step({ step: 'cancel' });
      if (r.ok) {
        setPhase('cancelled');
        tell(view, 'rejected');
      } else setNotice(t(refusalKey(String(r.body.code ?? ''))));
    } catch {
      setNotice(t('refused.failed'));
    } finally {
      busy.current = false;
    }
  };

  // Opened as a popup by the app: it can close itself (a browser refuses for a tab it did not
  // open), and after a cancel or a success made on this page it does, after a moment.
  const [popup, setPopup] = React.useState(false);
  React.useEffect(() => setPopup(Boolean(window.opener)), []);
  const closes =
    popup &&
    (phase === 'cancelled' || phase === 'done') &&
    phase !== phaseOf(initial);
  React.useEffect(() => {
    if (!closes) return;
    const timer = setTimeout(() => window.close(), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [closes]);

  const { summary } = view;
  const rows: [string, string][] = summary.fields.map((field) => [
    t(`field.${field.name}`),
    'text' in field ? field.text : t(field.choice),
  ]);

  return (
    <AuthFrame>
      <AuthCard>
        <div className="flex items-center gap-3">
          <ClientMark name={view.appName} />
          <div className="flex flex-col gap-1">
            <AuthTitle>{t('title')}</AuthTitle>
            <p className="text-2 text-neutral-11">
              {t('asks', { app: view.appName, channel: view.channelSlug })}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-2">
          <dt className="text-neutral-11">{t('field.operation')}</dt>
          <dd className="text-4 font-medium text-foreground">
            {t(operationKey(summary.operation))}
          </dd>
          {rows.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="text-neutral-11">{label}</dt>
              <dd className="break-words text-foreground">{value}</dd>
            </React.Fragment>
          ))}
        </dl>
        <div className="flex items-start justify-between gap-2">
          <p className="text-2 text-neutral-11">
            {t('signedIn', { person: personName })}
          </p>
          <Info
            className="-mr-1.5"
            subject={t(operationKey(summary.operation))}
          >
            <InfoPoints texts={[t('details')]} />
          </Info>
        </div>
        {notice ? <Notice text={notice} /> : null}
        {otherWallet ? (
          <SwitchAccount
            channel={view.channelSlug}
            operationId={view.operationId}
          />
        ) : null}
        <Footer
          phase={phase}
          view={view}
          ready={!isLoading && (!isAuthenticated || Boolean(signer))}
          onApprove={approve}
          onCancel={cancel}
          closing={closes}
          canClose={popup}
        />
      </AuthCard>
    </AuthFrame>
  );
}

function phaseOf(view: ApproveView): Phase {
  switch (view.status) {
    case 'pending':
      return 'review';
    case 'signing':
      return 'elsewhere';
    case 'submitted':
      return 'waiting';
    case 'confirmed':
      return 'done';
    case 'rejected':
      return 'cancelled';
    case 'unknown':
      // Sent, and not compared with the chain yet: the page's own reading settles it.
      return view.error?.code === 'not_checked' ? 'unchecked' : 'unknown';
    case 'failed':
      return 'failed';
    default:
      return 'refused';
  }
}

function refusalKey(code: string) {
  switch (code) {
    case 'not_pending':
      return 'refused.notPending';
    case 'app_not_allowed':
      return 'refused.appNotAllowed';
    case 'no_wallet':
      return 'refused.noWallet';
    case 'signer_mismatch':
      return 'refused.signerMismatch';
    case 'slug_taken':
      return 'refused.slugTaken';
    case 'already_created':
      return 'refused.alreadyCreated';
    case 'signer_invalid':
    case 'signed_out':
      return 'refused.signedOut';
    case 'unavailable':
      return 'refused.unavailable';
    default:
      return 'refused.failed';
  }
}

function Notice({ text }: { text: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 border border-warning-7 bg-warning-2 p-3 text-2 text-warning-11"
    >
      <TriangleAlert
        className="mt-0.5 size-4 shrink-0"
        strokeWidth={1.75}
        aria-hidden
      />
      <p>{text}</p>
    </div>
  );
}

function Footer({
  phase,
  view,
  ready,
  onApprove,
  onCancel,
  closing,
  canClose,
}: {
  phase: Phase;
  view: ApproveView;
  ready: boolean;
  onApprove: () => void;
  onCancel: () => void;
  closing: boolean;
  canClose: boolean;
}) {
  const t = useTranslations('AuthServer.operation');
  const line = (text: string) => (
    <p role="status" className="text-3 text-foreground">
      {text}
    </p>
  );
  /** A final state: the outcome, and a way out of the window. */
  const final = (outcome: React.ReactNode) => (
    <div className="flex flex-col gap-3">
      {outcome}
      {closing ? (
        <p className="text-1 text-neutral-11">{t('closing')}</p>
      ) : null}
      {canClose ? (
        <Button variant="outline" onClick={() => window.close()}>
          {t('close')}
        </Button>
      ) : null}
    </div>
  );
  switch (phase) {
    case 'review':
      if (!view.appAllowed) return <Notice text={t('refused.appNotAllowed')} />;
      if (view.walletUnavailable)
        return <Notice text={t('refused.unavailable')} />;
      if (!view.signer) return <Notice text={t('refused.noWallet')} />;
      return (
        <div className="flex flex-col gap-2">
          <Button onClick={onApprove} disabled={!ready}>
            {t('approve')}
          </Button>
          <Button variant="outline" onClick={onCancel}>
            {t('cancel')}
          </Button>
        </div>
      );
    case 'approving':
    case 'signing':
      return line(t('state.signing'));
    case 'waiting':
      return line(t('state.waiting'));
    case 'unchecked':
      return line(t('state.notChecked'));
    case 'elsewhere':
      return line(t('state.elsewhere'));
    case 'done':
      return final(line(t('state.done')));
    case 'cancelled':
      return final(line(t('state.cancelled')));
    case 'unknown':
      return final(<Notice text={t('state.unknown')} />);
    case 'unrecorded':
      return final(<Notice text={t('state.unrecorded')} />);
    case 'failed':
      return final(<Notice text={t(failureKey(view.error?.code))} />);
    default:
      return final(
        <Notice
          text={t(
            view.status === 'expired' ? 'state.expired' : 'refused.notPending',
          )}
        />,
      );
  }
}
