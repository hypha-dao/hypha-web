import { TabSegmentLoading } from '../_components/tab-segment-loading';

export default function Loading() {
  return (
    <TabSegmentLoading
      layout="overview"
      showTitle={false}
      holdId="overview-loading"
    />
  );
}
