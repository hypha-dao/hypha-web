'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ScanLine } from 'lucide-react';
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

  return (
    <>
      <button
        type="button"
        aria-label={t('button')}
        title={t('button')}
        className="inline-flex size-8 shrink-0 items-center justify-center border border-border text-foreground hover:bg-accent-2"
        onClick={() => setOpen(true)}
      >
        <ScanLine className="size-4" strokeWidth={1.5} aria-hidden />
      </button>
      <WalletQrScanDialog open={open} onOpenChange={setOpen} onScan={onScan} />
    </>
  );
}

function WalletQrScanDialog({
  open,
  onOpenChange,
  onScan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScan: (payment: WalletPaymentQr) => void;
}) {
  const t = useTranslations('WalletScan');
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  const [message, setMessage] = useState<string | null>(null);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!open) return;
    const video = videoRef.current;
    const session = {
      cancelled: false,
      frame: 0,
      stream: null as MediaStream | null,
    };
    setMessage(null);

    async function start() {
      if (!video || !navigator.mediaDevices?.getUserMedia) {
        setMessage(t('missing'));
        return;
      }
      try {
        session.stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
      } catch {
        try {
          session.stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        } catch {
          if (!session.cancelled) setMessage(t('denied'));
          return;
        }
      }
      if (session.cancelled) {
        stop(session.stream);
        return;
      }
      video.srcObject = session.stream;
      await video.play();
      const jsQR = (await import('jsqr')).default as JsQr;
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
              setMessage(t('unread'));
            } else if (!isBasePaymentQr(payment)) {
              setMessage(t('wrongNetwork'));
            } else {
              onScanRef.current(payment);
              onOpenChange(false);
              return;
            }
          }
        }
        session.frame = requestAnimationFrame(tick);
      };
      session.frame = requestAnimationFrame(tick);
    }

    void start();
    return () => {
      session.cancelled = true;
      cancelAnimationFrame(session.frame);
      stop(session.stream);
      if (video) video.srcObject = null;
    };
  }, [open, onOpenChange, t]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogTitle className="pr-8 text-3">{t('title')}</DialogTitle>
        <p className="text-1 text-neutral-11">{t('hint')}</p>
        <div className="relative aspect-square overflow-hidden bg-black">
          <video
            ref={videoRef}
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

function stop(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}
