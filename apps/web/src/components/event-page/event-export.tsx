'use client';

import { RsvpExport } from '@hypha-platform/epics/rsvp';
import { useRsvpApi } from './use-rsvp-api';

/** The organisers' export, for a page that has a place for it. */
export function EventExport({ eventSlug }: { eventSlug: string }) {
  const { accountId, api } = useRsvpApi(eventSlug);
  return <RsvpExport key={accountId} api={api} />;
}
