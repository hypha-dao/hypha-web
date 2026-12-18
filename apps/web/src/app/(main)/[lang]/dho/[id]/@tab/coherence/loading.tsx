import { TabSegmentLoading } from '../_components/tab-segment-loading';

export default function Loading() {
  return (
    <TabSegmentLoading
      layout="coherence"
      showTitle={false}
      holdId="coherence-loading"
    />
  );
}
