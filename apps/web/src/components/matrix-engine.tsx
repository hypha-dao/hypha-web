'use client';

import { MatrixProvider } from '@hypha-platform/core/matrix-provider';

/** Headless Matrix session. Publishes into the shell store; does not wrap the tree. */
export function MatrixEngine() {
  return <MatrixProvider headless />;
}
