import 'server-only';
import { NextResponse } from 'next/server';
import {
  connectionFor,
  type RsvpErrorCode,
  type RsvpResult,
} from '@hypha-platform/core/server';

const STATUS: Record<RsvpErrorCode, number> = {
  event_not_found: 404,
  rsvp_closed: 409,
  event_ended: 409,
  form_changed: 409,
  invalid_rsvp: 400,
  name_required: 400,
  account_lookup_failed: 503,
  not_registered: 404,
  invalid_email: 400,
  no_account_email: 409,
  email_link_too_soon: 429,
  email_link_limit: 429,
  email_link_max: 429,
  email_link_not_sent: 503,
  not_organiser: 403,
};

/** For every answer that depends on who is signed in. */
export const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

export const rsvpDb = () =>
  connectionFor({ actor: { kind: 'service', name: 'rsvp' } });

/** An unexpected error: logged without personal data, and nothing about it in the answer. */
export function rsvpFailure(
  error: unknown,
  headers?: Record<string, string>,
): NextResponse {
  // The driver's message when there is one: a wrapping message can carry the query's
  // parameters, which are personal data.
  const source = error instanceof Error && error.cause ? error.cause : error;
  console.error(
    'rsvp request failed:',
    source instanceof Error ? source.message : 'unknown error',
  );
  return NextResponse.json(
    { error: 'internal_error' },
    { status: 500, headers },
  );
}

/** A core result as a response: the value, or `{ error, issues? }` with its status. */
export async function rsvpResponse<T>(
  run: () => Promise<RsvpResult<T>>,
  headers?: Record<string, string>,
): Promise<NextResponse> {
  try {
    const result = await run();
    if (result.ok) return NextResponse.json(result.value, { headers });
    const { error, issues } = result;
    return NextResponse.json(
      { error, ...(issues ? { issues } : {}) },
      { status: STATUS[error], headers },
    );
  } catch (error) {
    return rsvpFailure(error, headers);
  }
}
