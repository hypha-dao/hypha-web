import { Locale } from '@hypha-platform/i18n';
import { SPACE_COHERENCE_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';

export const getDhoPathCoherence = (lang: Locale, id: string) => {
  return `/${lang}/dho/${id}/${SPACE_COHERENCE_PATH_SEGMENT}`;
};
