import { notFound, redirect } from 'next/navigation';
import { findSpaceInviteLinkByCode } from '@hypha-platform/core/server';
import {
  isSpaceInviteCode,
  parseSpaceInviteLayout,
  parseSpaceInviteLocale,
  parseSpaceInviteTheme,
  shareInviteDestinationPath,
} from '@hypha-platform/core/space/invite-link';
import { db } from '@hypha-platform/storage-postgres';
import type { Locale } from '@hypha-platform/i18n';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ lang: Locale; code: string }>;
  searchParams: Promise<{ layout?: string; lang?: string; theme?: string }>;
};

/** Short invite URL. Sends the visitor into the space with the chosen defaults. */
export default async function InviteLinkPage({
  params,
  searchParams,
}: PageProps) {
  const { lang: pathLang, code } = await params;
  const query = await searchParams;
  if (!isSpaceInviteCode(code)) notFound();

  const link = await findSpaceInviteLinkByCode({ code }, { db });
  if (!link) notFound();

  const locale =
    parseSpaceInviteLocale(query.lang) ??
    parseSpaceInviteLocale(pathLang) ??
    'en';
  const layout = parseSpaceInviteLayout(query.layout) ?? 'focus';
  const theme = parseSpaceInviteTheme(query.theme);

  redirect(
    shareInviteDestinationPath({
      lang: locale,
      spaceSlug: link.spaceSlug,
      code,
      layout,
      theme,
    }),
  );
}
