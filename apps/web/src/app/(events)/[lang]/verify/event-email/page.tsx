import type { Metadata } from 'next';
import { VerifyEventEmail } from './_components/verify-event-email';

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** The address holds the link's token. */
export const metadata: Metadata = {
  robots: { index: false },
  referrer: 'no-referrer',
};

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() ?? '';

/**
 * Public: the token from the email is the proof (#3153). Not in the app's layout: its header sends an
 * account without a profile to sign-up, and a guest may never make one.
 */
export default async function Page({ searchParams }: PageProps) {
  const { event, token } = await searchParams;
  return <VerifyEventEmail eventSlug={one(event)} token={one(token)} />;
}
