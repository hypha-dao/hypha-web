'use client';

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';

const MatrixEngine = dynamic(
  () => import('./matrix-engine').then((mod) => mod.MatrixEngine),
  { ssr: false },
);

export function ConditionalMatrixProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {enabled ? <MatrixEngine /> : null}
      {children}
    </>
  );
}
