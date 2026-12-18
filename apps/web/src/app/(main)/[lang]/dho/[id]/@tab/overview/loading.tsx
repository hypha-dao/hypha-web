import { TabLoadingSkeleton } from '../_components/tab-loading-skeleton';
import { OverviewLoadingHold } from './_components/overview-loading-hold';

export default function Loading() {
  return (
    <>
      <OverviewLoadingHold />
      <TabLoadingSkeleton layout="overview" showTitle={false} />
    </>
  );
}
