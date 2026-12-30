'use client';

import { useForm } from 'react-hook-form';
import {
  schemaCreateAgreementForm,
  createAgreementFiles,
  useJwt,
  useMe,
  useCreateCoreContributorOrchestrator,
  schemaCoreContributorRole,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Button, Form, Separator } from '@hypha-platform/ui';
import React from 'react';
import { useRouter } from 'next/navigation';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { useConfig } from 'wagmi';
import {
  clearResubmitProposalSessionStorage,
  useClearResubmitOnSuccess,
  useProposalFormSectionFocus,
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { CreateAgreementBaseFields } from '../../agreements';
import { useTranslations } from 'next-intl';
import { useLocalizedProposalResolver } from '../hooks/use-localized-proposal-resolver';
import { useSpaceOnChainCheck } from '../hooks/use-space-on-chain-check';

const CORE_CONTRIBUTOR_RESUBMIT_SEGMENT = 'core-contributor';

type FormValues = z.infer<typeof schemaCreateAgreementForm>;

const fullSchemaCreateCoreContributorForm = schemaCreateAgreementForm
  .extend(createAgreementFiles)
  .extend({
    roleTitle: schemaCoreContributorRole.shape.roleTitle,
    durationValue: schemaCoreContributorRole.shape.durationValue,
    durationUnit: schemaCoreContributorRole.shape.durationUnit,
    timeCommitmentPercent:
      schemaCoreContributorRole.shape.timeCommitmentPercent,
    compensationPeriod: schemaCoreContributorRole.shape.compensationPeriod,
    responsibilities: schemaCoreContributorRole.shape.responsibilities,
    payouts: schemaCoreContributorRole.shape.payouts,
  });

interface CreateCoreContributorFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const CreateCoreContributorForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateCoreContributorFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const router = useRouter();
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createCoreContributor,
    reset,
    currentAction,
    isError,
    isPending,
    progress,
  } = useCreateCoreContributorOrchestrator({ authToken: jwt, config });
  const resolver = useLocalizedProposalResolver(
    fullSchemaCreateCoreContributorForm,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      recipient: '',
      roleTitle: '',
      durationValue: 6,
      durationUnit: 'months',
      // No default: the member states the time commitment themselves.
      timeCommitmentPercent: undefined,
      compensationPeriod: 'month',
      payouts: [
        {
          amount: '',
          token: '',
        },
      ],
      responsibilities: [{ text: '' }],
      label: 'Core Contributor',
    },
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  useProposalFormSectionFocus();
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    CORE_CONTRIBUTOR_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);

  React.useEffect(() => {
    if (progress === 100 && successfulUrl) {
      clearResubmitProposalSessionStorage();
      router.push(successfulUrl);
    }
  }, [progress, successfulUrl, router]);

  const handleCreate = async (data: FormValues) => {
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    const parsed = schemaCoreContributorRole.safeParse({
      recipient: data.recipient,
      roleTitle: data.roleTitle,
      durationValue: data.durationValue,
      durationUnit: data.durationUnit,
      timeCommitmentPercent: data.timeCommitmentPercent,
      compensationPeriod: data.compensationPeriod,
      payouts: data.payouts,
      responsibilities: data.responsibilities,
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.') as keyof FormValues;
        form.setError(path as never, {
          type: 'manual',
          message: issue.message,
        });
      }
      return;
    }

    const { frequency: _unusedFrequency, ...agreement } = data;
    await createCoreContributor({
      ...agreement,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      ...parsed.data,
      payouts: parsed.data.payouts.map(({ amount, token }) => ({
        amount: String(amount ?? '0'),
        token: token ?? '',
      })),
    });
  };

  return (
    <SpaceLoadingBackdrop
      showKeepWindowOpenMessage={true}
      keepWindowOpenMessage={tAgreementFlow('loadingBackdrop.keepWindowOpen')}
      fullHeight={true}
      progress={progress}
      isLoading={isPending || isError}
      message={
        isError ? (
          <div className="flex flex-col">
            <div>{tSpaces('errorOhSnap')}</div>
            <Button onClick={reset}>{tSpaces('reset')}</Button>
          </div>
        ) : (
          <div>{currentAction}</div>
        )
      }
    >
      <Form {...form}>
        <form
          ref={formRef}
          onSubmit={form.handleSubmit(handleCreate)}
          className="flex flex-col gap-5"
        >
          <CreateAgreementBaseFields
            key={resubmitKey}
            creator={{
              id: person?.id,
              avatar: person?.avatarUrl || '',
              name: person?.name || '',
              surname: person?.surname || '',
            }}
            successfulUrl={successfulUrl}
            closeUrl={successfulUrl}
            backUrl={backUrl}
            isLoading={false}
            label={tAgreementFlow('labels.coreContributor')}
            progress={progress}
          />
          {plugin}
          <Separator />
          {spaceOnChainError}
          <div className="flex justify-end w-full">
            <Button type="submit">{tAgreementFlow('buttons.publish')}</Button>
          </div>
        </form>
      </Form>
    </SpaceLoadingBackdrop>
  );
};
