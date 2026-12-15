import { tryDecodeUriPart } from '@hypha-platform/ui-utils';
import { useParams } from 'next/navigation';

/**
 * The slug of the proposal in the URL, as it is stored. `useParams` hands the
 * segment over still percent-encoded (`%3A` for a `:`), which no lookup by
 * slug would find.
 */
export const useDocumentSlug = () => {
  const params = useParams();
  return tryDecodeUriPart(params.documentSlug as string);
};
