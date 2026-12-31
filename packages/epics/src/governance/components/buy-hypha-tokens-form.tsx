'use client';

import { useForm } from 'react-hook-form';
import {
  schemaBuyHyphaTokensForm,
  useMe,
  TOKENS,
  useBuyHyphaTokensOrchestrator,
  useJwt,
  useSpaceDetailsWeb3Rpc,
} from '@hypha-platform/core/client';
import { z } from 'zod';
import { Form, Separator, Button } from '@hypha-platform/ui';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import { useConfig } from 'wagmi';
import { useAssets, useFundWallet } from '../../treasury';
import React from 'react';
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

const BUY_HYPHA_RESUBMIT_SEGMENT = 'buy-hypha-tokens';

const RECIPIENT_SPACE_ADDRESS = '0x3dEf11d005F8C85c93e3374B28fcC69B25a650Af';
const PAYMENT_TOKEN = TOKENS.find((t) => t.symbol === 'USDC');

const conbinedSchemaBuyHyphaTokens = schemaBuyHyphaTokensForm;
type FormValues = z.infer<typeof conbinedSchemaBuyHyphaTokens>;

interface BuyHyphaTokensFormProps {
  successfulUrl: string;
  backUrl?: string;
  children: React.ReactNode;
  spaceId: number | undefined | null;
  web3SpaceId?: number | null;
}

export const BuyHyphaTokensForm = ({
  successfulUrl,
  backUrl,
  children,
  spaceId,
  web3SpaceId,
}: BuyHyphaTokensFormProps) => {
  const { ensureSpaceOnChain, spaceOnChainError } = useSpaceOnChainCheck();
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const { spaceDetails } = useSpaceDetailsWeb3Rpc({
    spaceId: web3SpaceId as number,
  });
  const { assets } = useAssets({ filter: { type: 'all' } });
  const paymentAsset = assets.find((a) => a.symbol === 'USDC');
  const [insufficientFunds, setInsufficientFunds] = React.useState(false);

  const { fundWallet } = useFundWallet({
    address: spaceDetails?.executor as `0x${string}`,
  });

  const {
    buyHyphaTokens,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useBuyHyphaTokensOrchestrator({ authToken: jwt, config });
  const resolver = useLocalizedProposalResolver(
    conbinedSchemaBuyHyphaTokens,
    tAgreementFlow,
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    mode: 'onChange',
    defaultValues: useProposalDraftDefaults('buy-hypha-tokens', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      creatorId: person?.id,
      spaceId: spaceId ?? undefined,
      payout: {
        amount: '',
        token: PAYMENT_TOKEN?.address ?? '',
      },
      recipient: RECIPIENT_SPACE_ADDRESS,
      label: 'Buy Hypha Tokens',
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });
  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    BUY_HYPHA_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'buy-hypha-tokens',
    progress === 100 && !isError,
  );

  React.useEffect(() => {
    if (spaceDetails?.executor && web3SpaceId) {
      form.setValue('buyerWeb3Id', web3SpaceId as number);
      form.setValue('buyerWallet', spaceDetails.executor as `0x${string}`);
    }
  }, [form, web3SpaceId, spaceDetails]);

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    if (!ensureSpaceOnChain(web3SpaceId)) return;
    if (!web3SpaceId || spaceId === undefined) return;

    const formAmount = parseFloat(data.payout.amount);
    const walletBalance = parseFloat((paymentAsset?.value ?? 0).toString());

    if (formAmount > walletBalance) {
      setInsufficientFunds(true);
      return;
    }

    try {
      await buyHyphaTokens({
        ...data,
        spaceId: spaceId as number,
        web3SpaceId: web3SpaceId,
        payout: {
          amount: data.payout.amount,
          token: data.payout.token,
        },
        recipient: data.recipient,
      });
    } catch (error) {
      console.error('Error creating buy hypha token proposal:', error);
    }
  };

  return (
    <SpaceLoadingBackdrop
      showKeepWindowOpenMessage={true}
      keepWindowOpenMessage={tAgreementFlow('loadingBackdrop.keepWindowOpen')}
      fullHeight={true}
      progress={progress}
      isLoading={isPending || isError || insufficientFunds}
      message={
        insufficientFunds ? (
          <div className="flex flex-col text-center gap-2 justify-center items-center">
            <span>
              {tAgreementFlow.rich(
                'buyHyphaTokensForm.insufficientFunds.fullMessage',
                {
                  token: paymentAsset?.symbol ?? 'USDC',
                  topUpLink: (chunks) => (
                    <button
                      type="button"
                      onClick={() => {
                        setInsufficientFunds(false);
                        fundWallet();
                      }}
                      aria-label={tAgreementFlow(
                        'buyHyphaTokensForm.insufficientFunds.topUpWith',
                        {
                          token: paymentAsset?.symbol ?? 'USDC',
                        },
                      )}
                      className="font-bold cursor-pointer text-accent-9 underline bg-transparent border-0 p-0"
                    >
                      {chunks}
                    </button>
                  ),
                },
              )}
            </span>
            <Button
              className="w-fit"
              onClick={() => {
                setInsufficientFunds(false);
                reset();
              }}
            >
              {tSpaces('reset')}
            </Button>
          </div>
        ) : isError ? (
          <ProposalPublishStatusMessage
            isError={isError}
            pendingOnChainLink={pendingOnChainLink}
            currentAction={currentAction}
            onReset={reset}
            onRetryLink={retryLink}
          />
        ) : (
          <div>{currentAction}</div>
        )
      }
    >
      <Form {...form}>
        <form
          ref={formRef}
          onSubmit={form.handleSubmit(handleCreate, () =>
            // Hidden buyer fields stay empty without an on-chain id.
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
            backLabel={tSpaces('backToSettings')}
            isLoading={false}
            label={tAgreementFlow('labels.buyHyphaTokensRewards')}
            progress={progress}
          />
          {children}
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
