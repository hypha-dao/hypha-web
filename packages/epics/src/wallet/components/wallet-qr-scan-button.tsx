'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Dialog, DialogContent, DialogTitle } from '@hypha-platform/ui';
import {
  isBasePaymentQr,
  parseWalletPaymentQr,
  type WalletPaymentQr,
} from '../payment-qr';

type JsQr = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { inversionAttempts?: 'dontInvert' },
) => { data: string } | null;

export function WalletQrScanButton({
  onScan,
}: {
  onScan: (payment: WalletPaymentQr) => void;
}) {
  const t = useTranslations('WalletScan');
  const [open, setOpen] = useState(false);
  const pendingCameraRef = useRef<Promise<MediaStream> | null>(null);

  useEffect(() => {
    const pending = pendingCameraRef;
    return () => {
      const request = pending.current;
      pending.current = null;
      void request?.then(stop).catch(() => undefined);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        aria-label={t('button')}
        title={t('button')}
        className="inline-flex shrink-0 items-center justify-center text-foreground hover:text-neutral-11"
        onClick={() => {
          // Ask during the click. The preview mounts a frame later and attaches
          // this stream; a request started then is no longer a user gesture.
          pendingCameraRef.current ??= captureCamera();
          setOpen(true);
        }}
      >
        <QrScanIcon className="size-5" />
      </button>
      <WalletQrScanDialog
        open={open}
        onOpenChange={setOpen}
        onScan={onScan}
        pendingCameraRef={pendingCameraRef}
      />
    </>
  );
}

function WalletQrScanDialog({
  open,
  onOpenChange,
  onScan,
  pendingCameraRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScan: (payment: WalletPaymentQr) => void;
  pendingCameraRef: { current: Promise<MediaStream> | null };
}) {
  const t = useTranslations('WalletScan');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onScanRef = useRef(onScan);
  const onOpenChangeRef = useRef(onOpenChange);
  const tRef = useRef(t);
  const [videoReady, setVideoReady] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [canRetry, setCanRetry] = useState(false);
  onScanRef.current = onScan;
  onOpenChangeRef.current = onOpenChange;
  tRef.current = t;

  // The dialog keeps its content unmounted for the commit that sets `open`,
  // so a camera request in that commit always sees a missing video element.
  const bindVideo = useCallback((node: HTMLVideoElement | null) => {
    videoRef.current = node;
    setVideoReady((ready) => {
      const next = node != null;
      return ready === next ? ready : next;
    });
  }, []);

  useEffect(() => {
    if (open) return;
    const pending = pendingCameraRef.current;
    pendingCameraRef.current = null;
    void pending?.then(stop).catch(() => undefined);
  }, [open]);

  useEffect(() => {
    if (!open || !videoReady) return;
    const video = videoRef.current;
    if (!video) return;

    const session = {
      cancelled: false,
      frame: 0,
      stream: null as MediaStream | null,
    };
    const pending = pendingCameraRef.current ?? captureCamera();
    pendingCameraRef.current = null;
    setMessage(null);
    setCanRetry(false);

    void (async () => {
      try {
        session.stream = await pending;
      } catch (error) {
        if (!session.cancelled) {
          setMessage(
            isUnavailable(error)
              ? tRef.current('missing')
              : tRef.current('denied'),
          );
        }
        return;
      }
      if (session.cancelled || videoRef.current !== video) {
        stop(session.stream);
        return;
      }
      video.srcObject = session.stream;
      try {
        await video.play();
      } catch {
        stop(session.stream);
        if (!session.cancelled) setMessage(tRef.current('denied'));
        return;
      }
      if (session.cancelled) {
        stop(session.stream);
        return;
      }
      let jsQR: JsQr;
      try {
        jsQR = (await import('jsqr')).default as JsQr;
      } catch {
        stop(session.stream);
        if (!session.cancelled) {
          setMessage(tRef.current('decoderFailed'));
          setCanRetry(true);
        }
        return;
      }
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      let lastScan = 0;
      const tick = (now: number) => {
        if (session.cancelled || !context) return;
        if (now - lastScan > 150 && video.readyState >= 2) {
          lastScan = now;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          context.drawImage(video, 0, 0);
          const image = context.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(image.data, image.width, image.height, {
            inversionAttempts: 'dontInvert',
          });
          if (code?.data) {
            const payment = parseWalletPaymentQr(code.data);
            if (!payment) {
              setMessage(tRef.current('unread'));
            } else if (!isBasePaymentQr(payment)) {
              setMessage(tRef.current('wrongNetwork'));
            } else {
              onScanRef.current(payment);
              onOpenChangeRef.current(false);
              return;
            }
          }
        }
        session.frame = requestAnimationFrame(tick);
      };
      session.frame = requestAnimationFrame(tick);
    })();

    return () => {
      session.cancelled = true;
      cancelAnimationFrame(session.frame);
      stop(session.stream);
      if (videoRef.current === video) video.srcObject = null;
    };
  }, [attempt, open, videoReady]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="pr-8 text-3">{t('title')}</DialogTitle>
        <p className="text-1 text-neutral-11">{t('hint')}</p>
        <div className="relative aspect-square overflow-hidden bg-black">
          <video
            ref={bindVideo}
            className="h-full w-full object-cover"
            muted
            playsInline
            autoPlay
          />
          <span className="pointer-events-none absolute top-4 left-4 size-6 border-t-2 border-l-2 border-white" />
          <span className="pointer-events-none absolute top-4 right-4 size-6 border-t-2 border-r-2 border-white" />
          <span className="pointer-events-none absolute bottom-4 left-4 size-6 border-b-2 border-l-2 border-white" />
          <span className="pointer-events-none absolute right-4 bottom-4 size-6 border-r-2 border-b-2 border-white" />
        </div>
        {message ? <p className="text-1 text-neutral-11">{message}</p> : null}
        {canRetry ? (
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            onClick={() => setAttempt((current) => current + 1)}
          >
            {t('retry')}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          onClick={() => onOpenChange(false)}
        >
          {t('close')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

async function captureCamera(): Promise<MediaStream> {
  const devices = navigator.mediaDevices;
  if (!devices?.getUserMedia) {
    throw new DOMException('Camera API missing', 'NotSupportedError');
  }
  try {
    return await devices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    });
  } catch (error) {
    if (isUnavailable(error) || isBlocked(error)) throw error;
    return devices.getUserMedia({ audio: false, video: true });
  }
}

function isUnavailable(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === 'NotFoundError' ||
      error.name === 'DevicesNotFoundError' ||
      error.name === 'NotSupportedError')
  );
}

function isBlocked(error: unknown) {
  return (
    error instanceof DOMException &&
    (error.name === 'NotAllowedError' ||
      error.name === 'PermissionDeniedError' ||
      error.name === 'SecurityError')
  );
}

function QrScanIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path
        d="M9 2.75H5.1A2.35 2.35 0 0 0 2.75 5.1V9M15 2.75h3.9a2.35 2.35 0 0 1 2.35 2.35V9M21.25 15v3.9a2.35 2.35 0 0 1-2.35 2.35H15M9 21.25H5.1a2.35 2.35 0 0 1-2.35-2.35V15"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M6.15 6.05h4.7v4.7h-4.7zm1.15 1.15h2.4v2.4h-2.4zm.5.5h1.4v1.4h-1.4zM6.15 13.25h4.7v4.7h-4.7zm1.15 1.15h2.4v2.4h-2.4zm.5.5h1.4v1.4h-1.4z"
      />
      <path
        fill="currentColor"
        d="M12.15 6.2h1.55v1.55h-1.55zm1.9 0h1.55v1.55h-1.55zm1.9 0h1.7v1.55h-1.7zM12.15 8.15h1.55v1.55h-1.55zm3.8 0h1.7v1.55h-1.7zM14.05 10.15h1.55v1.55h-1.55zM12.15 13.35h1.55v1.55h-1.55zm3.8 0h1.7v1.55h-1.7zM14.05 15.25h1.55v1.55h-1.55zM12.15 16.4h1.55v1.45h-1.55z"
      />
    </svg>
  );
}

function stop(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
