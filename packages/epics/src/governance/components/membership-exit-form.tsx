'use client';

import {
  schemaMembershipExitForm,
  Space,
  useJwt,
  useMe,
  useMembershipExitOrchestrator,
} from '@hypha-platform/core/client';
import React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import {
  useClearResubmitOnSuccess,
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { useConfig } from 'wagmi';
import { Button, Form, Separator } from '@hypha-platform/ui';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import { useTranslations } from 'next-intl';
import { useLocalizedProposalResolver } from '../hooks/use-localized-proposal-resolver';
import { useSpaceOnChainCheck } from '../hooks/use-space-on-chain-check';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../../proposal-drafts/use-proposal-draft';

const MEMBERSHIP_EXIT_RESUBMIT_SEGMENT = 'membership-exit';

const combinedSchemaMembershipExit = schemaMembershipExitForm;
type FormValues = z.infer<typeof combinedSchemaMembershipExit>;

interface MembershipExitFormProps {
  spaceId: number | undefined | null;
  web3SpaceId?: number | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const MembershipExitForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: MembershipExitFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const resolver = useLocalizedProposalResolver(
    combinedSchemaMembershipExit,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    mode: 'onChange',
    defaultValues: useProposalDraftDefaults('membership-exit', {
      label: 'Membership Exit',
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      space: web3SpaceId ?? undefined,
      member: undefined,
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    MEMBERSHIP_EXIT_RESUBMIT_SEGMENT,
  );

  const { jwt } = useJwt();
  const config = useConfig();
  const {
    membershipExitAction,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useMembershipExitOrchestrator({ authToken: jwt, config });

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'membership-exit',
    progress === 100 && !isError,
  );

  const handleCreate = React.useCallback(
    async (data: FormValues) => {
      if (pendingOnChainLink) {
        await retryLink();
        return;
      }
      if (!ensureSpaceOnChain(web3SpaceId)) return;
      if (!data.space || !data.member) {
        return;
      }

      try {
        await membershipExitAction({
          ...data,
          web3SpaceId: data.space,
          member: data.member,
        });
      } catch (error) {
        console.error('Error creating membership exit proposal:', error);
      }
    },
    [
      membershipExitAction,
      ensureSpaceOnChain,
      web3SpaceId,
      pendingOnChainLink,
      retryLink,
    ],
  );

  const handleInvalid = async (err?: any) => {
    console.warn('Error on Member Exit:', err);
    // The hidden `space` field is empty when there is no on-chain id.
    ensureSpaceOnChain(web3SpaceId);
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
          onSubmit={form.handleSubmit(handleCreate, handleInvalid)}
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
            backLabel={tSpaces('backToSettings')}
            isLoading={false}
            label={tAgreementFlow('labels.membershipExit')}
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
