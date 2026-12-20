// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { schemaCreateProposalChangeVotingMethod } from '@hypha-platform/core/client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useSyncProposalFormIds } from '../use-sync-proposal-form-ids';

afterEach(cleanup);

const PERSON_ID = 2_718_281;
const SPACE_ID = 3_141_592;
const MEMBER_ADDRESS = '0x1111111111111111111111111111111111111111';

type FormValues = z.infer<typeof schemaCreateProposalChangeVotingMethod>;

const filledDefaults = (
  creatorId: number | undefined,
  spaceId: number | undefined,
): FormValues => ({
  title: 'Change voting method',
  description: 'Switch to 1 Voice 1 Vote',
  spaceId: spaceId as FormValues['spaceId'],
  creatorId: creatorId as FormValues['creatorId'],
  members: [{ member: MEMBER_ADDRESS, number: 1000 }],
  token: 'CVOICE',
  quorumAndUnity: { quorum: 20, unity: 51 },
  votingMethod: '1v1v',
  autoExecution: true,
});

function useChangeVotingMethodForm(
  creatorId: number | undefined,
  spaceId: number | undefined,
) {
  const form = useForm<FormValues>({
    resolver: zodResolver(schemaCreateProposalChangeVotingMethod),
    defaultValues: filledDefaults(creatorId, spaceId),
  });
  useSyncProposalFormIds(form, { creatorId, spaceId });
  return form;
}

describe('useSyncProposalFormIds', () => {
  it('lets Publish succeed after person.id arrives post-mount (hard reload)', async () => {
    const onValid = vi.fn();
    const onInvalid = vi.fn();
    const { result, rerender } = renderHook(
      ({ creatorId, spaceId }) => useChangeVotingMethodForm(creatorId, spaceId),
      {
        initialProps: {
          creatorId: undefined as number | undefined,
          spaceId: SPACE_ID as number | undefined,
        },
      },
    );

    await act(async () => {
      await result.current.handleSubmit(onValid, onInvalid)();
    });
    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalled();
    expect(onInvalid.mock.calls[0]?.[0]).toHaveProperty('creatorId');

    rerender({ creatorId: PERSON_ID, spaceId: SPACE_ID });

    onValid.mockClear();
    onInvalid.mockClear();
    await act(async () => {
      await result.current.handleSubmit(onValid, onInvalid)();
    });
    expect(onInvalid).not.toHaveBeenCalled();
    expect(onValid).toHaveBeenCalledTimes(1);
    expect(onValid.mock.calls[0]?.[0].creatorId).toBe(PERSON_ID);
    expect(onValid.mock.calls[0]?.[0].spaceId).toBe(SPACE_ID);
  });

  it('syncs spaceId when it resolves after mount', async () => {
    const onValid = vi.fn();
    const onInvalid = vi.fn();
    const { result, rerender } = renderHook(
      ({ creatorId, spaceId }) => useChangeVotingMethodForm(creatorId, spaceId),
      {
        initialProps: {
          creatorId: PERSON_ID as number | undefined,
          spaceId: undefined as number | undefined,
        },
      },
    );

    await act(async () => {
      await result.current.handleSubmit(onValid, onInvalid)();
    });
    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalled();

    rerender({ creatorId: PERSON_ID, spaceId: SPACE_ID });

    onValid.mockClear();
    onInvalid.mockClear();
    await act(async () => {
      await result.current.handleSubmit(onValid, onInvalid)();
    });
    expect(onInvalid).not.toHaveBeenCalled();
    expect(onValid.mock.calls[0]?.[0].spaceId).toBe(SPACE_ID);
  });

  it('does not write creatorId 0 or spaceId 0 into the form', () => {
    const { result, rerender } = renderHook(
      ({ creatorId, spaceId }) => useChangeVotingMethodForm(creatorId, spaceId),
      {
        initialProps: {
          creatorId: undefined as number | undefined,
          spaceId: undefined as number | undefined,
        },
      },
    );
    expect(result.current.getValues('creatorId')).toBeUndefined();
    expect(result.current.getValues('spaceId')).toBeUndefined();

    rerender({ creatorId: 0, spaceId: 0 });
    expect(result.current.getValues('creatorId')).toBeUndefined();
    expect(result.current.getValues('spaceId')).toBeUndefined();
  });
});
