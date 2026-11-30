'use client';

import Link from 'next/link';
import { ChevronLeftIcon } from '@radix-ui/react-icons';
import { Text } from '@radix-ui/themes';
import { useTranslations } from 'next-intl';

/** Profile breadcrumb. Same target for every persona (home). */
export function ProfileBackLink({ lang }: { lang: string }) {
  const tNav = useTranslations('Navigation');

  return (
    <Link href={`/${lang}/home`} className="cursor-pointer flex items-center">
      <ChevronLeftIcon width={16} height={16} />
      <Text className="text-sm">{tNav('home')}</Text>
    </Link>
  );
}
