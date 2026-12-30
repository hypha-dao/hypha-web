'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { RSVP_CHANGE_EVENT, type RsvpChangeDetail } from './page-events';
import type { RsvpApi, RsvpFile } from './rsvp-api';

import './rsvp-form.css';

function keepFile({ filename, content }: RsvpFile) {
  const url = URL.createObjectURL(content);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  // Not at once: some browsers read the file only after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * The organisers' download of every RSVP, for anywhere on a page that has the form: the form says
 * who is an organiser, so nothing is asked twice. Nobody else sees it, and the server checks again.
 * Give it a `key` per account: a file still on its way when the account leaves is then not saved.
 */
export function RsvpExport({ api }: { api: Pick<RsvpApi, 'exportAll'> }) {
  const t = useTranslations('Rsvp.organiser');
  const locale = useLocale();
  const [organiser, setOrganiser] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');

  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useEffect(() => {
    const onChange = (event: Event) =>
      setOrganiser((event as CustomEvent<RsvpChangeDetail>).detail.organiser);
    window.addEventListener(RSVP_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(RSVP_CHANGE_EVENT, onChange);
  }, []);

  if (!organiser) return null;
  const download = async () => {
    setState('busy');
    const answer = await api.exportAll();
    if (!here.current) return;
    if (answer.ok) keepFile(answer.value);
    setState(answer.ok ? 'idle' : 'failed');
  };
  return (
    <div className="rsvp rsvp-export" lang={locale}>
      <p>{t('title')}</p>
      <button
        type="button"
        className="rsvp-link"
        disabled={state === 'busy'}
        onClick={() => void download()}
      >
        {t(state === 'busy' ? 'downloading' : 'download')}
      </button>
      {state === 'failed' ? (
        <p className="rsvp-error" role="alert">
          {t('failed')}
        </p>
      ) : null}
    </div>
  );
}
