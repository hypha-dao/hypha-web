'use client';

import { useForm } from 'react-hook-form';
import {
  schemaDeployFundsForm,
  useJwt,
  useMe,
  useCreateDeployFundsOrchestrator,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Button, Form, Separator } from '@hypha-platform/ui';
import React from 'react';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { useConfig } from 'wagmi';
import {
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

const DEPLOY_FUNDS_RESUBMIT_SEGMENT = 'deploy-funds';

const fullSchemaCreateDeployFundsForm = schemaDeployFundsForm;

type FormValues = z.infer<typeof fullSchemaCreateDeployFundsForm>;

interface CreateDeployFundsFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const CreateDeployFundsForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateDeployFundsFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createDeployFunds,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useCreateDeployFundsOrchestrator({ authToken: jwt, config });
  const resolver = useLocalizedProposalResolver(
    fullSchemaCreateDeployFundsForm,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('deploy-funds', {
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
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    DEPLOY_FUNDS_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(form, 'deploy-funds', progress === 100 && !isError);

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

    console.log('deploy-funds data', {
      ...data,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      recipient: data.recipient,
      payouts: data.payouts.map(({ amount, token }) => ({
        amount: amount ?? '0',
        token: token ?? '',
      })),
    });

    await createDeployFunds({
      ...data,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      recipient: data.recipient,
      payouts: data.payouts.map(({ amount, token }) => ({
        amount: amount ?? '0',
        token: token ?? '',
      })),
      label: 'Funding',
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
            label={tAgreementFlow('labels.funding')}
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
