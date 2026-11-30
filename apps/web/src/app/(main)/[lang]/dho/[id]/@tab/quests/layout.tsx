import { ListDetailSlide } from '@web/components/list-detail-slide';
import { ReactNode } from 'react';

export default function QuestsTabLayout({ children }: { children: ReactNode }) {
  return <ListDetailSlide kind="quest">{children}</ListDetailSlide>;
}
