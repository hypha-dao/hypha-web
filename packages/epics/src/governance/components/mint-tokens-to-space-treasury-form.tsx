'use client';

import { useForm } from 'react-hook-form';
import {
  schemaMintTokensToSpaceTreasury,
  schemaMintTokensToSpaceTreasuryForm,
  useMe,
  useJwt,
  useCreateMintTokensToSpaceTreasuryOrchestrator,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Button, Form, Separator } from '@hypha-platform/ui';
import React from 'react';
import { useConfig } from 'wagmi';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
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

const MINT_RESUBMIT_SEGMENT = 'mint-tokens-to-space-treasury';

type FormValues = z.infer<typeof schemaMintTokensToSpaceTreasury>;

const fullSchemaMintTokensToSpaceTreasury = schemaMintTokensToSpaceTreasuryForm;

interface MintTokensToSpaceTreasuryFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  closeUrl?: string;
  plugin: React.ReactNode;
}

export const MintTokensToSpaceTreasuryForm = ({
  successfulUrl,
  backUrl,
  closeUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: MintTokensToSpaceTreasuryFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createMintTokensToSpaceTreasury,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useCreateMintTokensToSpaceTreasuryOrchestrator({
    authToken: jwt,
    config,
  });
  const resolver = useLocalizedProposalResolver(
    fullSchemaMintTokensToSpaceTreasury,
    tAgreementFlow,
  );

  const [formError, setFormError] = React.useState<string | null>(null);

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('mint-tokens-to-space-treasury', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      label: 'Treasury Minting',
      mint: {
        amount: undefined,
        token: undefined,
      },
    }),
    mode: 'onChange',
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    MINT_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'mint-tokens-to-space-treasury',
    progress === 100 && !isError,
  );

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    setFormError(null);
    await createMintTokensToSpaceTreasury({
      ...data,
      mint: {
        amount: Number(data.mint.amount),
        token: data.mint.token as `0x${string}`,
      },
      spaceId: spaceId as number,
      web3SpaceId: web3SpaceId as number,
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
            closeUrl={closeUrl || successfulUrl}
            backUrl={backUrl}
            backLabel={tSpaces('backToSettings')}
            isLoading={false}
            label={tAgreementFlow('labels.treasuryMinting')}
            progress={progress}
          />
          {plugin}
          <Separator />
          <div className="flex flex-col gap-2">
            {formError && (
              <div className="text-error-11 text-2 font-medium">
                {formError}
              </div>
            )}
            {spaceOnChainError}
            <div className="flex justify-end w-full">
              <Button type="submit">{tAgreementFlow('buttons.publish')}</Button>
            </div>
          </div>
        </form>
      </Form>
    </SpaceLoadingBackdrop>
  );
};
