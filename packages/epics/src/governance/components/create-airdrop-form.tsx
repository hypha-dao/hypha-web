'use client';

import { useForm } from 'react-hook-form';
import {
  schemaAirdropForm,
  useJwt,
  useMe,
  useCreateAirdropOrchestrator,
  assertAirdropOwnershipRecipientsAreMembers,
  AIRDROP_OWNERSHIP_RECIPIENT_NOT_MEMBER,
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

const AIRDROP_RESUBMIT_SEGMENT = 'airdrop';

const fullSchemaCreateAirdropForm = schemaAirdropForm;

type FormValues = z.infer<typeof fullSchemaCreateAirdropForm>;

interface CreateAirdropFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

/**
 * Form for creating an airdrop proposal. Collects the base agreement fields plus
 * the airdrop plugin (token, method, recipients), then drives
 * {@link useCreateAirdropOrchestrator}, showing localized progress while the
 * Web2/Web3 proposal is created.
 */
export const CreateAirdropForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateAirdropFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createAirdrop,
    reset,
    retryLink,
    pendingOnChainLink,
    currentTask,
    isError,
    isPending,
    progress,
  } = useCreateAirdropOrchestrator({ authToken: jwt, config });

  const progressMessage =
    currentTask != null
      ? tAgreementFlow(`createAirdropProgress.${currentTask}`)
      : null;
  const resolver = useLocalizedProposalResolver(
    fullSchemaCreateAirdropForm,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('airdrop', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      airdrop: {
        method: 'transfer',
        token: '',
        recipients: [
          {
            recipient: '',
            amount: '',
          },
        ],
      },
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    AIRDROP_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(form, 'airdrop', progress === 100 && !isError);

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    if (typeof spaceId !== 'number') {
      console.error('Airdrop spaceId is missing');
      return;
    }

    const { method, token, recipients } = data.airdrop ?? {};
    if (!recipients || recipients.length === 0) {
      console.error('Airdrop recipients are missing');
      return;
    }

    // Ownership tokens only allow executor transfers/mints to on-chain members.
    // Validate before starting the orchestrator so we never create a doomed
    // Web2/Web3 proposal (hard gate also lives in useAirdropMutationsWeb3Rpc).
    if (typeof web3SpaceId === 'number' && token) {
      try {
        await assertAirdropOwnershipRecipientsAreMembers({
          spaceId: web3SpaceId,
          tokenAddress: token,
          recipients: recipients.map((row) => row.recipient),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const translationKey =
          message === AIRDROP_OWNERSHIP_RECIPIENT_NOT_MEMBER
            ? 'proposalErrors.airdropOwnershipRecipientsMustBeMembers'
            : 'proposalErrors.airdropOwnershipMembershipCheckFailed';
        form.setError('airdrop.recipients', {
          type: 'manual',
          message: tAgreementFlow(translationKey),
        });
        return;
      }
    }

    // The token and method are chosen once; expand into one allocation per
    // recipient so each becomes a single mint/transfer action on execution.
    await createAirdrop({
      ...data,
      spaceId,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      airdrop: recipients.map(({ recipient, amount }) => ({
        method,
        recipient,
        token: token ?? '',
        amount: amount ?? '0',
      })),
      label: 'Airdrop',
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
          currentAction={progressMessage}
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
            label={tAgreementFlow('labels.airdrop')}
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
