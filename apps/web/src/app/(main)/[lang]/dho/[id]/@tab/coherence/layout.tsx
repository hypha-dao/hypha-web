import { ListDetailSlide } from '@web/components/list-detail-slide';
import { ReactNode } from 'react';

export default function CoherenceTabLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <ListDetailSlide kind="signal">{children}</ListDetailSlide>;
}
