'use client';

import {
  schemaSpaceSettingsTransparencyForm,
  useMe,
  useChangeSpaceTransparencySettingsOrchestrator,
  useJwt,
} from '@hypha-platform/core/client';
import { SpaceLoadingBackdrop } from '../../spaces/components/space-loading-backdrop';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Form } from '@hypha-platform/ui';
import React from 'react';
import { useConfig } from 'wagmi';
import { CreateAgreementBaseFields } from '../../agreements';
import { ProposalPublishStatusMessage } from './proposal-publish-status-message';
import {
  useClearResubmitOnSuccess,
  useResubmitProposalData,
  useScrollToErrors,
  useSyncProposalFormIds,
} from '../../hooks';
import { TransparencyLevel } from '../../spaces/components/transparency-level';
import { useSpaceDiscoverability } from '../../spaces/hooks/use-space-discoverability';
import { useTranslations } from 'next-intl';
import { useLocalizedProposalResolver } from '../hooks/use-localized-proposal-resolver';
import { hasResubmitDataForTemplate } from '../../utils/resubmit-proposal-template';
import {
  useProposalDraftAutosave,
  useProposalDraftDefaults,
} from '../../proposal-drafts/use-proposal-draft';

const TRANSPARENCY_RESUBMIT_SEGMENT = 'space-settings-transparency';

type FormValues = z.infer<typeof schemaSpaceSettingsTransparencyForm>;

interface CreateProposalChangeSpaceTransparencySettingsFormProps {
  spaceId: number | undefined | null;
  web3SpaceId: number | undefined | null;
  successfulUrl: string;
  backUrl?: string;
  plugin: React.ReactNode;
}

export const CreateProposalChangeSpaceTransparencySettingsForm = ({
  successfulUrl,
  backUrl,
  spaceId,
  web3SpaceId,
  plugin,
}: CreateProposalChangeSpaceTransparencySettingsFormProps) => {
  const tSpaces = useTranslations('Spaces');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const { person } = useMe();
  const { jwt } = useJwt();
  const config = useConfig();
  const {
    createChangeSpaceTransparencySettings,
    reset,
    retryLink,
    pendingOnChainLink,
    currentAction,
    isError,
    isPending,
    progress,
  } = useChangeSpaceTransparencySettingsOrchestrator({
    authToken: jwt,
    config,
  });
  const resolver = useLocalizedProposalResolver(
    schemaSpaceSettingsTransparencyForm,
    tAgreementFlow,
  );

  const {
    discoverability,
    access,
    isLoading: isLoadingDiscoverability,
  } = useSpaceDiscoverability({
    spaceId: (web3SpaceId ?? spaceId ?? undefined) as number | undefined,
  });

  const skipLiveTransparencySyncForResubmit = React.useMemo(
    () => hasResubmitDataForTemplate(TRANSPARENCY_RESUBMIT_SEGMENT),
    [],
  );

  const formRef = React.useRef<HTMLFormElement>(null);
  const form = useForm<FormValues>({
    resolver,
    defaultValues: useProposalDraftDefaults('space-settings-transparency', {
      title: '',
      description: '',
      leadImage: undefined,
      attachments: undefined,
      spaceId: spaceId ?? undefined,
      creatorId: person?.id,
      spaceDiscoverability: discoverability ?? TransparencyLevel.PUBLIC,
      spaceActivityAccess: access ?? TransparencyLevel.ORGANISATION,
      label: 'Space Transparency',
    }),
  });

  useSyncProposalFormIds(form, { creatorId: person?.id, spaceId });

  React.useEffect(() => {
    if (skipLiveTransparencySyncForResubmit) {
      return;
    }
    if (!isLoadingDiscoverability) {
      if (discoverability !== undefined) {
        form.setValue('spaceDiscoverability', discoverability, {
          shouldDirty: false,
        });
      }
      if (access !== undefined) {
        form.setValue('spaceActivityAccess', access, { shouldDirty: false });
      }
    }
  }, [
    discoverability,
    access,
    isLoadingDiscoverability,
    form,
    skipLiveTransparencySyncForResubmit,
  ]);

  useScrollToErrors(form, formRef);
  const { resubmitKey } = useResubmitProposalData(
    form,
    spaceId,
    person?.id,
    TRANSPARENCY_RESUBMIT_SEGMENT,
  );

  useClearResubmitOnSuccess(progress === 100 && !isError);
  useProposalDraftAutosave(
    form,
    'space-settings-transparency',
    progress === 100 && !isError,
  );

  const handleCreate = async (data: FormValues) => {
    if (pendingOnChainLink) {
      await retryLink();
      return;
    }
    await createChangeSpaceTransparencySettings({
      ...data,
      spaceId: spaceId as number,
      ...(typeof web3SpaceId === 'number' ? { web3SpaceId } : {}),
    });
  };

  const onInvalid = async (err: any) => {
    console.log('Invalid form:', err);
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
          onSubmit={form.handleSubmit(handleCreate, onInvalid)}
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
            backUrl={backUrl}
            backLabel={tSpaces('backToSettings')}
            closeUrl={successfulUrl}
            isLoading={isPending}
            label={tAgreementFlow('labels.spaceTransparency')}
            progress={progress}
          />
          {plugin}
          <div className="flex justify-end w-full">
            <Button type="submit" disabled={isPending}>
              {tAgreementFlow('buttons.publish')}
            </Button>
          </div>
        </form>
      </Form>
    </SpaceLoadingBackdrop>
  );
};
