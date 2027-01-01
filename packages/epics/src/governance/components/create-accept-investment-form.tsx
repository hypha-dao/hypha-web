'use client';

import React, { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import {
  schemaAcceptInvestmentForm,
  useJwt,
  useMe,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Button, Form, Separator } from '@hypha-platform/ui';
import { useCreateAcceptInvestmentOrchestrator } from '@hypha-platform/core/client';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { useConfig } from 'wagmi';
import {
  useScrollToErrors,
  useResubmitProposalData,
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

const fullSchemaCreateAcceptInvestmentForm = schemaAcceptInvestmentForm;

type FormValues = z.infer<typeof fullSchemaCreateAcceptInvestmentForm>;

interface CreateAcceptInvestmentFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const CreateAcceptInvestmentForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateAcceptInvestmentFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createAcceptInvestment,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
    errors: orchestratorErrors,
  } = useCreateAcceptInvestmentOrchestrator({ authToken: jwt, config });
  const resolver = useLocalizedProposalResolver(
    fullSchemaCreateAcceptInvestmentForm,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('accept-investment', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      label: 'Investment',
      recipient: '',
      investorSendLegs: [{ amount: '', token: '' as `0x${string}` }],
      spaceReceiveLegs: [{ amount: '', token: '' as `0x${string}` }],
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(form, spaceId, person?.id);
  useProposalDraftAutosave(
    form,
    'accept-investment',
    progress === 100 && !isError,
  );

  const tAcceptForm = useTranslations(
    'AgreementFlow.plugins.acceptInvestmentForm',
  );

  const submitErrorMessage = useMemo(() => {
    const first = orchestratorErrors[0];
    const raw =
      first instanceof Error
        ? first.message
        : typeof first === 'string'
        ? first
        : '';
    if (!raw) return '';
    if (/NotMember/i.test(raw)) return tAcceptForm('notMemberRevert');
    if (/rejected|denied|user rejected|cancelled/i.test(raw))
      return tAcceptForm('walletRejected');
    if (
      /HYPHA_ESCROW_ADDRESS_MISSING|NEXT_PUBLIC_ESCROW_IMPLEMENTATION_ADDRESS/i.test(
        raw,
      )
    ) {
      return tAcceptForm('escrowNotConfigured');
    }
    return raw;
  }, [orchestratorErrors, tAcceptForm]);

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    await createAcceptInvestment({
      ...data,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      label: 'Investment',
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
          pendingOnChainLink ? (
            <ProposalPublishStatusMessage
              isError={isError}
              pendingOnChainLink={pendingOnChainLink}
              currentAction={currentAction}
              onReset={reset}
              onRetryLink={retryLink}
            />
          ) : (
            <div className="flex flex-col gap-3 items-stretch max-w-md mx-auto px-2">
              <div className="text-center">{tSpaces('errorOhSnap')}</div>
              {submitErrorMessage ? (
                <div className="text-sm text-neutral-11 text-center break-words">
                  {submitErrorMessage}
                </div>
              ) : null}
              <Button onClick={reset}>{tSpaces('reset')}</Button>
            </div>
          )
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
            label={tAgreementFlow('labels.investment')}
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
