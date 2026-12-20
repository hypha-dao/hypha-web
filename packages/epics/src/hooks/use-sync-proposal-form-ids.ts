'use client';

import React from 'react';
import type {
  FieldValues,
  Path,
  PathValue,
  UseFormReturn,
} from 'react-hook-form';

type ProposalFormIdFields = {
  creatorId?: number | null;
  spaceId?: number | null;
};

/**
 * `react-hook-form` applies `defaultValues` only on the first mount.
 * `useMe()` (and occasionally `spaceId`) resolve after that on a hard reload,
 * so Publish can fail zod on `creatorId: z.number().min(1)` with no UI
 * because many proposal forms call `handleSubmit` without `onInvalid`.
 */
export function useSyncProposalFormIds<TFieldValues extends FieldValues>(
  form: UseFormReturn<TFieldValues>,
  { creatorId, spaceId }: ProposalFormIdFields,
): void {
  React.useEffect(() => {
    if (typeof creatorId === 'number' && creatorId >= 1) {
      form.setValue(
        'creatorId' as Path<TFieldValues>,
        creatorId as PathValue<TFieldValues, Path<TFieldValues>>,
      );
    }
  }, [creatorId, form]);

  React.useEffect(() => {
    if (typeof spaceId === 'number' && spaceId >= 1) {
      form.setValue(
        'spaceId' as Path<TFieldValues>,
        spaceId as PathValue<TFieldValues, Path<TFieldValues>>,
      );
    }
  }, [spaceId, form]);
}
