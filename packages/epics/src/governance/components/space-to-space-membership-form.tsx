'use client';

import { Separator, Form, Button } from '@hypha-platform/ui';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import {
  useMe,
  schemaSpaceToSpaceMembershipForm,
  Space,
  useSpaceToSpaceMembershipOrchestrator,
  useJwt,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { useConfig } from 'wagmi';
import React from 'react';
import { useSpaceTokenRequirementsByAddress } from '../hooks';
import {
  useClearResubmitOnSuccess,
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { useTranslations } from 'next-intl';
import { useLocalizedProposalResolver } from '../hooks/use-localized-proposal-resolver';
import { useSpaceOnChainCheck } from '../hooks/use-space-on-chain-check';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../../proposal-drafts/use-proposal-draft';

const STS_RESUBMIT_SEGMENT = 'space-to-space-membership';

interface SpaceToSpaceMembershipFormProps {
  successfulUrl: string;
  backUrl?: string;
  children?: React.ReactNode;
  spaceId: number | undefined | null;
  web3SpaceId?: number | null;
  spaces?: Space[];
}

const combinedSchemaSpaceToSpaceMembership = schemaSpaceToSpaceMembershipForm;
type FormValues = z.infer<typeof combinedSchemaSpaceToSpaceMembership>;

export const SpaceToSpaceMembershipForm = ({
  successfulUrl,
  backUrl,
  children,
  spaceId,
  web3SpaceId,
  spaces,
}: SpaceToSpaceMembershipFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const resolver = useLocalizedProposalResolver(
    combinedSchemaSpaceToSpaceMembership,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    mode: 'onChange',
    defaultValues: useProposalDraftDefaults('space-to-space-membership', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      creatorId: person?.id,
      spaceId: spaceId ?? undefined,
      space: undefined,
      member: undefined,
      label: 'Space To Space',
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    STS_RESUBMIT_SEGMENT,
  );

  const { jwt } = useJwt();
  const config = useConfig();
  const {
    spaceToSpaceAction,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useSpaceToSpaceMembershipOrchestrator({ authToken: jwt, config, spaces });

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'space-to-space-membership',
    progress === 100 && !isError,
  );

  const spaceAddress = form.watch('space');

  const { hasTokenRequirements, hasEnoughTokens, missingTokenMessage } =
    useSpaceTokenRequirementsByAddress({
      spaceAddress,
      spaces,
    });

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    const targetSpace = spaces?.find(
      (s) => s.address?.toLowerCase() === data.space?.toLowerCase(),
    );
    if (
      data.space &&
      !ensureSpaceOnChain(web3SpaceId, targetSpace?.web3SpaceId)
    ) {
      return;
    }
    if (!data.space || !data.member) return;

    if (hasTokenRequirements && !hasEnoughTokens) {
      console.warn('Cannot submit proposal: not enough tokens.');
      return;
    }

    try {
      await spaceToSpaceAction({
        ...data,
        spaceId: spaceId as number,
        web3SpaceId: web3SpaceId as number,
        space: data.space,
        member: data.member,
      });
    } catch (error) {
      console.error(
        'Error creating space to space membership proposal:',
        error,
      );
    }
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
            backLabel={tSpaces('backToSettings')}
            isLoading={false}
            label={tAgreementFlow('labels.spaceToSpace')}
            progress={progress}
          />
          {children}

          <Separator />

          {spaceOnChainError}
          <div className="flex justify-end w-full">
            <Button
              disabled={hasTokenRequirements && !hasEnoughTokens}
              type="submit"
            >
              {tAgreementFlow('buttons.publish')}
            </Button>
          </div>

          {hasTokenRequirements && !hasEnoughTokens && (
            <div className="text-error-11 text-2">{missingTokenMessage}</div>
          )}
        </form>
      </Form>
    </SpaceLoadingBackdrop>
  );
};
