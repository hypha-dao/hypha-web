import { SPACE_CONTEXT_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';
import { Locale } from '@hypha-platform/i18n';

export const getDhoPathContext = (lang: Locale, id: string) => {
  return `/${lang}/dho/${id}/${SPACE_CONTEXT_PATH_SEGMENT}`;
};
