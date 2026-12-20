import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Proposal create forms seed `creatorId: person?.id` in `defaultValues`.
 * `useMe()` is often still empty on a hard reload, so those forms must
 * call `useSyncProposalFormIds` or Publish fails zod silently.
 */
const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const SCAN_ROOTS = [
  'packages/epics/src/governance/components',
  'packages/epics/src/space-context/components',
];

function proposalFormFiles(): string[] {
  return execFileSync('git', ['ls-files', '--', ...SCAN_ROOTS], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => /form[^/]*\.tsx$/.test(file));
}

describe('proposal form creatorId / spaceId sync guard', () => {
  it('passes person.id into the sync hook when defaultValues seed creatorId from useMe', () => {
    const offenders: string[] = [];
    for (const relative of proposalFormFiles()) {
      const text = readFileSync(path.join(REPO_ROOT, relative), 'utf8');
      if (!text.includes('creatorId: person?.id')) continue;
      if (!/useSyncProposalFormIds\(\s*form,\s*\{[^}]*creatorId:/.test(text)) {
        offenders.push(relative);
      }
    }
    expect(offenders).toEqual([]);
  });
});
