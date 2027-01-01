// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import {
  coreContributorFormFromRecord,
  schemaCoreContributorRole,
  type CoreContributorRecord,
} from '@hypha-platform/core/client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type Resolver } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RESUBMIT_PROPOSAL_DATA_KEY } from '../../utils/resubmit-proposal-template';

vi.mock('next/navigation', () => ({
  usePathname: () => '/en/dho/vault-test/agreements/create/core-contributor',
}));

import { useResubmitProposalData } from '../use-resubmit-proposal-data';

const PERSON_ID = 2_718_281;
const SPACE_ID = 3_141_592;

// The role fields of the create form, validated by the same schema pieces.
const schema = z.object({
  roleTitle: schemaCoreContributorRole.shape.roleTitle,
  durationValue: schemaCoreContributorRole.shape.durationValue,
  durationUnit: schemaCoreContributorRole.shape.durationUnit,
  timeCommitmentPercent: schemaCoreContributorRole.shape.timeCommitmentPercent,
  compensationPeriod: schemaCoreContributorRole.shape.compensationPeriod,
  payouts: schemaCoreContributorRole.shape.payouts,
  responsibilities: schemaCoreContributorRole.shape.responsibilities,
});

/** What the inputs hold: the time commitment is text until it is validated. */
type FormValues = {
  title: string;
  description: string;
  recipient: string;
  roleTitle: string;
  durationValue: number;
  durationUnit: string;
  timeCommitmentPercent?: number | string;
  compensationPeriod?: string;
  payouts: { amount: string; token: string }[];
  responsibilities: { text: string }[];
};

/**
 * The create form as it opens: nothing chosen for the time commitment or the
 * compensation period, and one blank compensation row.
 */
function useCoreContributorCreateForm() {
  const form = useForm<FormValues>({
    resolver: zodResolver(schema) as unknown as Resolver<FormValues>,
    defaultValues: {
      title: '',
      description: '',
      recipient: '',
      roleTitle: '',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent: undefined,
      compensationPeriod: undefined,
      payouts: [{ amount: '', token: '' }],
      responsibilities: [{ text: '' }],
    },
  });
  useResubmitProposalData(
    form as never,
    SPACE_ID,
    PERSON_ID,
    'core-contributor',
  );
  // Read here so the form reports validation errors to the test.
  return { form, errors: form.formState.errors };
}

function savedRole(
  timeCommitmentPercent: number | null | 'never-saved',
): CoreContributorRecord {
  return {
    roleTitle: 'Community steward',
    durationValue: 9,
    durationUnit: 'weeks',
    ...(timeCommitmentPercent === 'never-saved'
      ? {}
      : { timeCommitmentPercent }),
    frequency: 'monthly',
    compensationPeriod: 'quarter',
    payouts: [
      { amount: '500', token: '0x2222222222222222222222222222222222222222' },
    ],
    responsibilities: ['Host weekly calls'],
    person: { address: '0x1111111111111111111111111111111111111111' },
  } as CoreContributorRecord;
}

/** What the proposal page stores when a member clicks Resubmit. */
function storeResubmit(role: CoreContributorRecord) {
  sessionStorage.setItem(
    RESUBMIT_PROPOSAL_DATA_KEY,
    JSON.stringify({
      resubmitTemplateSegment: 'core-contributor',
      title: 'Renew the steward role',
      description: 'Same role, another term.',
      coreContributorForm: coreContributorFormFromRecord(role),
    }),
  );
}

async function openResubmit(role: CoreContributorRecord) {
  storeResubmit(role);
  const view = renderHook(() => useCoreContributorCreateForm());
  await waitFor(() =>
    expect(view.result.current.form.getValues('roleTitle')).toBe(
      'Community steward',
    ),
  );
  return view;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

describe('resubmitting a Core Contributor proposal', () => {
  it.each([1, 45, 100])(
    'restores a saved time commitment of %s%% with the other role fields',
    async (percent) => {
      const { result } = await openResubmit(savedRole(percent));

      expect(result.current.form.getValues()).toMatchObject({
        roleTitle: 'Community steward',
        durationValue: 9,
        durationUnit: 'weeks',
        timeCommitmentPercent: percent,
        compensationPeriod: 'quarter',
        responsibilities: [{ text: 'Host weekly calls' }],
      });
      await waitFor(() =>
        expect(result.current.form.formState.isValidating).toBe(false),
      );
      expect(result.current.errors.timeCommitmentPercent).toBeUndefined();
    },
  );

  it.each([['never-saved' as const], [null]])(
    'opens a role saved before the field existed (%j) with the field empty and no error yet',
    async (legacy) => {
      const { result } = await openResubmit(savedRole(legacy));

      // The rest of the old role is restored as before.
      expect(result.current.form.getValues()).toMatchObject({
        roleTitle: 'Community steward',
        durationValue: 9,
        durationUnit: 'weeks',
        compensationPeriod: 'quarter',
        responsibilities: [{ text: 'Host weekly calls' }],
      });
      expect(
        result.current.form.getValues('timeCommitmentPercent'),
      ).toBeUndefined();
      await waitFor(() =>
        expect(result.current.form.formState.isValidating).toBe(false),
      );
      expect(result.current.errors.timeCommitmentPercent).toBeUndefined();
    },
  );

  it('asks an old role for its time commitment on Publish, then publishes once it is given', async () => {
    const { result } = await openResubmit(savedRole('never-saved'));
    const onValid = vi.fn();
    const onInvalid = vi.fn();

    await act(async () => {
      await result.current.form.handleSubmit(onValid, onInvalid)();
    });
    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledTimes(1);
    expect(Object.keys(onInvalid.mock.calls[0]![0])).toEqual([
      'timeCommitmentPercent',
    ]);
    expect(onInvalid.mock.calls[0]![0].timeCommitmentPercent.message).toBe(
      'Please enter a time commitment.',
    );

    await act(async () => {
      // Text, as the number input gives it to the form.
      result.current.form.setValue('timeCommitmentPercent', '30');
      await result.current.form.handleSubmit(onValid, onInvalid)();
    });
    expect(onValid).toHaveBeenCalledTimes(1);
    expect(onValid.mock.calls[0]![0]).toMatchObject({
      roleTitle: 'Community steward',
      timeCommitmentPercent: 30,
    });
  });

  it('reopens a role that stated no compensation with both fields empty, and publishes it as it is', async () => {
    const { result } = await openResubmit({
      ...savedRole(45),
      compensationPeriod: null,
      payouts: [],
    });
    const onValid = vi.fn();
    const onInvalid = vi.fn();

    // Nothing is filled in for the role: the form keeps what it opened with.
    expect(result.current.form.getValues('compensationPeriod')).toBeUndefined();
    expect(result.current.form.getValues('payouts')).toEqual([
      { amount: '', token: '' },
    ]);
    await waitFor(() =>
      expect(result.current.form.formState.isValidating).toBe(false),
    );
    expect(result.current.errors.compensationPeriod).toBeUndefined();
    expect(result.current.errors.payouts).toBeUndefined();
    await act(async () => {
      await result.current.form.handleSubmit(onValid, onInvalid)();
    });

    expect(onInvalid).not.toHaveBeenCalled();
    expect(onValid).toHaveBeenCalledTimes(1);
    const published = onValid.mock.calls[0]![0] as Record<string, unknown>;
    expect(published.roleTitle).toBe('Community steward');
    expect(published.payouts).toEqual([]);
    expect(published.compensationPeriod).toBeUndefined();
  });
});
