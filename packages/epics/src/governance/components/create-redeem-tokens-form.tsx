'use client';

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  schemaRedeemTokensForm,
  useJwt,
  useMe,
  extractRevertReason,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Button, Form, Separator } from '@hypha-platform/ui';
import React from 'react';
import { useCreateRedeemTokensOrchestrator } from '@hypha-platform/core/client';
import { useRouter } from 'next/navigation';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { useTranslations } from 'next-intl';
import {
  BlockchainErrorText,
  isBlockchainErrorMessage,
} from '../../common/format-blockchain-error';
import { useConfig } from 'wagmi';
import {
  useClearResubmitOnSuccess,
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import {
  RedeemSubmitGuardProvider,
  useRedeemSubmitGuard,
} from '../../agreements/plugins/redeem-tokens/submit-guard-context';
import { useSpaceOnChainCheck } from '../hooks/use-space-on-chain-check';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../../proposal-drafts/use-proposal-draft';

const REDEEM_TOKENS_RESUBMIT_SEGMENT = 'redeem-tokens';

const fullSchemaCreateRedeemTokensForm = schemaRedeemTokensForm;

type FormValues = z.infer<typeof fullSchemaCreateRedeemTokensForm>;

interface CreateRedeemTokensFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

const CreateRedeemTokensFormInner = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateRedeemTokensFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const redeemGuard = useRedeemSubmitGuard();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createRedeemTokens,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useCreateRedeemTokensOrchestrator({ authToken: jwt, config });

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver: zodResolver(fullSchemaCreateRedeemTokensForm),
    defaultValues: useProposalDraftDefaults('redeem-tokens', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      redemptions: [
        {
          token: '',
          amount: '',
        },
      ],
      conversions: [
        {
          asset: '',
          percentage: '100.00',
        },
      ],
      redemptionVaultWeb3SpaceId: web3SpaceId ?? undefined,
    }),
  });

  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    REDEEM_TOKENS_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(form, 'redeem-tokens', progress === 100 && !isError);

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    if (!redeemGuard.canSubmit) {
      form.setError('root', {
        message:
          redeemGuard.blockMessage ??
          'Please fix the redemption amounts before publishing.',
      });
      return;
    }

    if (!data.redemptions || data.redemptions.length === 0) {
      console.error('Redemptions are missing');
      return;
    }

    console.log('redeem-tokens data', {
      ...data,
      spaceId: spaceId as number,
      web3SpaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
      redemptionVaultWeb3SpaceId:
        typeof data.redemptionVaultWeb3SpaceId === 'number'
          ? data.redemptionVaultWeb3SpaceId
          : typeof web3SpaceId === 'number'
          ? web3SpaceId
          : undefined,
      redemptions: data.redemptions.map(({ amount, token }) => ({
        amount: amount ?? '0',
        token: token ?? '',
      })),
      conversions: data.conversions.map(({ asset, percentage }) => ({
        asset: asset ?? '',
        percentage: percentage ?? '0',
      })),
    });

    const proposalWeb3SpaceId = web3SpaceId;

    if (proposalWeb3SpaceId == null) {
      form.setError('root', {
        message:
          'This space is not configured on-chain yet, so redeem proposals cannot be created.',
      });
      return;
    }

    const redemptionVaultWeb3SpaceId =
      typeof data.redemptionVaultWeb3SpaceId === 'number'
        ? data.redemptionVaultWeb3SpaceId
        : proposalWeb3SpaceId;

    const [redemption] = data.redemptions;
    if (!redemption) {
      console.error('Redemption is missing');
      return;
    }

    try {
      await createRedeemTokens({
        ...data,
        spaceId: spaceId as number,
        web3SpaceId: proposalWeb3SpaceId,
        redemption: {
          amount: redemption.amount ?? '0',
          token: redemption.token ?? '',
          vaultWeb3SpaceId: redemptionVaultWeb3SpaceId,
        },
        conversions: data.conversions.map(({ asset, percentage }) => ({
          asset: asset ?? '',
          percentage: percentage ?? '0',
        })),
        label: 'Redeem Tokens',
      });
    } catch (error) {
      console.error('Redeem tokens failed:', error);
      let errorMessage: string =
        'An error occurred while processing your redeem tokens. Please try again.';

      if (error instanceof Error) {
        if (error.message.includes('Execution reverted with reason:')) {
          const match = error.message.match(
            /Execution reverted with reason: (.*?)\./,
          );
          errorMessage =
            match && match[1]
              ? extractRevertReason(match[1])
              : 'Contract execution failed.';
        } else if (isBlockchainErrorMessage(error.message)) {
          errorMessage = error.message;
        }

        console.error(errorMessage);
      }

      form.setError('root', { message: errorMessage });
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
        pendingOnChainLink ? (
          <ProposalPublishStatusMessage
            isError={isError}
            pendingOnChainLink={pendingOnChainLink}
            currentAction={currentAction}
            onReset={reset}
            onRetryLink={retryLink}
          />
        ) : isError ? (
          <div className="flex flex-col">
            <div>{tAgreementFlow('loadingBackdrop.errorTitle')}</div>
            {form.formState.errors.root?.message ? (
              <BlockchainErrorText
                className="text-destructive"
                message={form.formState.errors.root.message}
              />
            ) : null}
            <Button onClick={reset}>
              {tAgreementFlow('loadingBackdrop.resetButton')}
            </Button>
          </div>
        ) : (
          <div>{currentAction}</div>
        )
      }
    >
      <Form {...form}>
        <form
          ref={formRef}
          onSubmit={form.handleSubmit(handleCreate, () =>
            // Without an on-chain id there is no vault to pick, so fields stay empty.
            ensureSpaceOnChain(web3SpaceId),
          )}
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
            label={tAgreementFlow('documentBadges.redeemTokens')}
            progress={progress}
          />
          {React.isValidElement(plugin)
            ? React.cloneElement(
                plugin as React.ReactElement<{ resubmitKey?: number }>,
                { resubmitKey },
              )
            : plugin}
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

export const CreateRedeemTokensForm = (props: CreateRedeemTokensFormProps) => (
  <RedeemSubmitGuardProvider>
    <CreateRedeemTokensFormInner {...props} />
  </RedeemSubmitGuardProvider>
);
