'use client';

import { useForm } from 'react-hook-form';
import {
  schemaCreateAgreementForm,
  schemaProposeContributionForm,
  shouldNavigateAfterProposalPublish,
  useJwt,
  useMe,
  useCreateProposeAContributionOrchestrator,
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
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import { useTranslations } from 'next-intl';
import { useLocalizedProposalResolver } from '../hooks/use-localized-proposal-resolver';
import { useSpaceOnChainCheck } from '../hooks/use-space-on-chain-check';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../../proposal-drafts/use-proposal-draft';

const CONTRIBUTION_RESUBMIT_SEGMENT = 'propose-contribution';

type FormValues = z.infer<typeof schemaCreateAgreementForm>;

const fullSchemaCreateProposeAContributionForm = schemaProposeContributionForm;

interface CreateProposeAContributionFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const CreateProposeAContributionForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateProposeAContributionFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tAgreementFlow = useTranslations('AgreementFlow');
  const router = useRouter();
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createProposeAContribution,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useCreateProposeAContributionOrchestrator({ authToken: jwt, config });
  const resolver = useLocalizedProposalResolver(
    fullSchemaCreateProposeAContributionForm,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('propose-contribution', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      recipient: '',
      payouts: [
        {
          amount: '',
          token: '',
        },
      ],
      label: 'Contribution',
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    CONTRIBUTION_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'propose-contribution',
    progress === 100 && !isError,
  );

  React.useEffect(() => {
    if (
      shouldNavigateAfterProposalPublish(progress, isError) &&
      successfulUrl
    ) {
      clearResubmitProposalSessionStorage();
      router.push(successfulUrl);
    }
  }, [progress, isError, successfulUrl, router]);

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    if (!data.recipient || !data.payouts || data.payouts.length === 0) {
      console.error('Recipient or payouts are missing');
      return;
    }

    await createProposeAContribution({
      ...data,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      recipient: data.recipient,
      payouts: data.payouts.map(({ amount, token }) => ({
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
        <ProposalPublishStatusMessage
          isError={isError}
          pendingOnChainLink={pendingOnChainLink}
          currentAction={currentAction}
          onReset={reset}
          onRetryLink={retryLink}
        />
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
            label={tAgreementFlow('labels.contribution')}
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
