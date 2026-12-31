'use client';

import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';
import React, { useCallback } from 'react';
import slugify from 'slugify';

import { useSpaceMutationsWeb2Rsc } from './useSpaceMutations.web2.rsc';
import { useSpaceMutationsWeb3Rpc } from './useSpaceMutations.web3.rpc';
import { useSWRConfig } from 'swr';
import useSWRMutation from 'swr/mutation';
import {
  schemaCreateSpace,
  schemaCreateSpaceFiles,
  schemaCreateSpaceWeb2,
  schemaCreateSpaceWeb3,
} from '../../validation';
import { useCreateEvent } from '../../../events';
import { useMe } from '../../../people';
import { publicClient } from '@hypha-platform/core/client';
import { getSpaceFromLogs } from '../web3/dao-space-factory/get-space-created-event';
import { useImageUpload } from '../../../assets/client';
import { CreateSpaceInput } from '../../types';
import {
  SpaceSlugTakenError,
  spaceSlugExistsEndpoint,
} from './space-slug-exists';
import {
  endSpaceSlugTry,
  holdSpaceSlug,
  releaseSpaceSlug,
} from './space-slug-hold';
import {
  clearExchangeCapitalsDraft,
  readExchangeCapitalsDraft,
} from '../../../network/capitals';

type UseCreateSpaceOrchestratorInput = {
  authToken?: string | null;
  config: Config;
};

export type TaskName =
  | 'UPLOAD_FILES'
  | 'CREATE_WEB3_SPACE'
  | 'CREATE_WEB2_SPACE';

export type TaskState = {
  [K in TaskName]: {
    status: TaskStatus;
    message?: string;
  };
};

export enum TaskStatus {
  IDLE = 'idle',
  IS_PENDING = 'isPending',
  IS_DONE = 'isDone',
  ERROR = 'error',
}

const taskActionDescriptions: Record<TaskName, string> = {
  UPLOAD_FILES: 'Uploading Space Images...',
  CREATE_WEB3_SPACE: 'Creating Web3 space...',
  CREATE_WEB2_SPACE: 'Creating Web2 space...',
};

export type ProgressAction =
  | { type: 'START_TASK'; taskName: TaskName; message?: string }
  | { type: 'COMPLETE_TASK'; taskName: TaskName; message?: string }
  | { type: 'SET_ERROR'; taskName: TaskName; message: string }
  | { type: 'RESET' };

const initialTaskState: TaskState = {
  UPLOAD_FILES: { status: TaskStatus.IDLE },
  CREATE_WEB3_SPACE: { status: TaskStatus.IDLE },
  CREATE_WEB2_SPACE: { status: TaskStatus.IDLE },
};

export const progressStateReducer = (
  state: TaskState,
  action: ProgressAction,
): TaskState => {
  return produce(state, (draft) => {
    switch (action.type) {
      case 'START_TASK':
        draft[action.taskName].status = TaskStatus.IS_PENDING;
        if (action.message) {
          draft[action.taskName].message = action.message;
        }
        break;
      case 'COMPLETE_TASK':
        draft[action.taskName].status = TaskStatus.IS_DONE;
        if (action.message) {
          draft[action.taskName].message = action.message;
        }
        break;
      case 'SET_ERROR':
        draft[action.taskName].status = TaskStatus.ERROR;
        draft[action.taskName].message = action.message;
        break;
      case 'RESET':
        return initialTaskState;
    }
  });
};

const computeProgress = (tasks: TaskState): number => {
  const taskList = Object.values(tasks);
  const totalTasks = taskList.length;
  if (totalTasks === 0) return 0;
  const completedTasks = taskList.filter(
    (task) => task.status === TaskStatus.IS_DONE,
  ).length;
  const inProgressTasks =
    taskList.filter((task) => task.status === TaskStatus.IS_PENDING).length *
    0.5;
  const progress = ((completedTasks + inProgressTasks) / totalTasks) * 100;
  return Math.min(100, Math.max(0, Math.round(progress)));
};

const getUploadResultUrl = (result: unknown): string | undefined => {
  if (!Array.isArray(result) || result.length === 0) return undefined;
  const first = result[0] as { ufsUrl?: unknown; url?: unknown } | undefined;
  if (!first) return undefined;
  if (typeof first.ufsUrl === 'string' && first.ufsUrl) return first.ufsUrl;
  if (typeof first.url === 'string' && first.url) return first.url;
  return undefined;
};

const getRequiredUploadResultUrl = (
  result: unknown,
  fieldName: string,
): string => {
  const uploadedUrl = getUploadResultUrl(result);
  if (!uploadedUrl) {
    throw new Error(`Upload failed: no URL returned for ${fieldName}`);
  }
  return uploadedUrl;
};

export const useCreateSpaceOrchestrator = ({
  authToken,
  config,
}: UseCreateSpaceOrchestratorInput) => {
  type CreateSpaceOrchestratorArg = Omit<
    z.infer<typeof schemaCreateSpace>,
    'logoUrl' | 'leadImage' | 'ecosystemLogoUrlLight' | 'ecosystemLogoUrlDark'
  > &
    Pick<
      z.infer<typeof schemaCreateSpaceFiles>,
      'logoUrl' | 'leadImage' | 'ecosystemLogoUrlLight' | 'ecosystemLogoUrlDark'
    >;

  const { createEvent } = useCreateEvent({ authToken });
  const { person } = useMe();
  const web2 = useSpaceMutationsWeb2Rsc(authToken);
  const web3 = useSpaceMutationsWeb3Rpc();
  const { upload: uploadImage } = useImageUpload({
    authorizationToken: authToken ?? undefined,
  });

  const [taskState, dispatch] = React.useReducer(
    progressStateReducer,
    initialTaskState,
  );

  const { mutate } = useSWRConfig();
  const [slugError, setSlugError] = React.useState<SpaceSlugTakenError>();
  const progress = computeProgress(taskState);
  const [currentAction, setCurrentAction] = React.useState<string>();

  const startTask = useCallback((taskName: TaskName) => {
    const action = taskActionDescriptions[taskName];
    setCurrentAction(action);
    dispatch({ type: 'START_TASK', taskName, message: action });
  }, []);

  const completeTask = useCallback(
    (taskName: TaskName) => {
      if (currentAction === taskActionDescriptions[taskName]) {
        setCurrentAction(undefined);
      }
      dispatch({ type: 'COMPLETE_TASK', taskName });
    },
    [currentAction],
  );

  const errorTask = useCallback(
    (taskName: TaskName, error: string) => {
      if (currentAction === taskActionDescriptions[taskName]) {
        setCurrentAction(undefined);
      }
      dispatch({ type: 'SET_ERROR', taskName, message: error });
    },
    [currentAction],
  );

  const resetTasks = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createSpace } = useSWRMutation(
    'createSpaceOrchestration',
    async (
      _,
      {
        arg,
      }: {
        arg: CreateSpaceOrchestratorArg;
      },
    ) => {
      // A new try: what the last one found about the slug no longer counts.
      setSlugError(undefined);
      let web3SpaceIdResult: number | undefined = undefined;
      let web3Executor: string | undefined = undefined;
      const uploadedFileUrls: {
        logoUrl?: string;
        leadImage?: string;
        ecosystemLogoUrlLight?: string;
        ecosystemLogoUrlDark?: string;
      } = {};

      const {
        logoUrl,
        leadImage,
        ecosystemLogoUrlLight,
        ecosystemLogoUrlDark,
        flags = [],
      } = arg;

      if (
        logoUrl ||
        leadImage ||
        ecosystemLogoUrlLight ||
        ecosystemLogoUrlDark
      ) {
        startTask('UPLOAD_FILES');

        const uploadPromises: Promise<void>[] = [];

        if (logoUrl instanceof File) {
          uploadPromises.push(
            uploadImage([logoUrl]).then((result) => {
              uploadedFileUrls.logoUrl = getRequiredUploadResultUrl(
                result,
                'logoUrl',
              );
            }),
          );
        } else if (typeof logoUrl === 'string' && logoUrl) {
          uploadedFileUrls.logoUrl = logoUrl;
        }

        if (leadImage instanceof File) {
          uploadPromises.push(
            uploadImage([leadImage]).then((result) => {
              uploadedFileUrls.leadImage = getRequiredUploadResultUrl(
                result,
                'leadImage',
              );
            }),
          );
        } else if (typeof leadImage === 'string' && leadImage) {
          uploadedFileUrls.leadImage = leadImage;
        }

        if (ecosystemLogoUrlLight instanceof File) {
          uploadPromises.push(
            uploadImage([ecosystemLogoUrlLight]).then((result) => {
              uploadedFileUrls.ecosystemLogoUrlLight =
                getRequiredUploadResultUrl(result, 'ecosystemLogoUrlLight');
            }),
          );
        } else if (
          typeof ecosystemLogoUrlLight === 'string' &&
          ecosystemLogoUrlLight
        ) {
          uploadedFileUrls.ecosystemLogoUrlLight = ecosystemLogoUrlLight;
        }

        if (ecosystemLogoUrlDark instanceof File) {
          uploadPromises.push(
            uploadImage([ecosystemLogoUrlDark]).then((result) => {
              uploadedFileUrls.ecosystemLogoUrlDark =
                getRequiredUploadResultUrl(result, 'ecosystemLogoUrlDark');
            }),
          );
        } else if (
          typeof ecosystemLogoUrlDark === 'string' &&
          ecosystemLogoUrlDark
        ) {
          uploadedFileUrls.ecosystemLogoUrlDark = ecosystemLogoUrlDark;
        }

        await Promise.all(uploadPromises);
        completeTask('UPLOAD_FILES');
      } else {
        startTask('UPLOAD_FILES');
        completeTask('UPLOAD_FILES');
      }

      if (!uploadedFileUrls.logoUrl || !uploadedFileUrls.leadImage) {
        throw new Error(
          'Logo and hero banner are required before creating a space.',
        );
      }

      startTask('CREATE_WEB3_SPACE');

      const isSandbox = flags.includes('sandbox');
      const isDemo = flags.includes('demo');
      const isLive = !isDemo && !isSandbox;

      let discoverability: number;
      if (
        typeof arg.discoverability === 'number' &&
        arg.discoverability >= 0 &&
        arg.discoverability <= 3
      ) {
        discoverability = arg.discoverability;
      } else if (isSandbox) {
        discoverability = 3;
      } else if (isDemo) {
        discoverability = 1;
      } else {
        discoverability = 0;
      }

      const access =
        typeof arg.access === 'number' && arg.access >= 0 && arg.access <= 3
          ? arg.access
          : 2;

      const joinMethod =
        typeof arg.joinMethod === 'number' &&
        arg.joinMethod >= 0 &&
        arg.joinMethod <= 3
          ? arg.joinMethod
          : 2;

      const inputCreateSpaceWeb3 = schemaCreateSpaceWeb3.parse({
        quorum: 50,
        unity: 80,
        votingPowerSource: 2,
        joinMethod,
        exitMethod: 1,
        access,
        discoverability,
      });

      // The slug the server will use when none is given.
      const slug = arg.slug || slugify(arg.title, { lower: true });
      let hold: { release: boolean };
      try {
        hold = await holdSpaceSlug(slug, authToken);
      } catch (error) {
        if (error instanceof SpaceSlugTakenError) {
          setSlugError(error);
          // The form asks this too: back on it, the link shows as taken.
          void mutate(spaceSlugExistsEndpoint(slug));
        }
        throw error;
      }

      let createdSpace: Awaited<ReturnType<typeof web2.createSpace>>;
      try {
        const txHash = await web3.createSpace(inputCreateSpaceWeb3);

        const receipt = await publicClient.waitForTransactionReceipt({
          hash: txHash as `0x${string}`,
        });

        const spaceData = getSpaceFromLogs(receipt.logs);
        if (!spaceData?.spaceId || !spaceData?.executor) {
          throw new Error(
            'Failed to extract spaceId and executor from transaction logs',
          );
        }

        web3SpaceIdResult = Number(spaceData.spaceId);
        web3Executor = spaceData.executor as string;
        completeTask('CREATE_WEB3_SPACE');

        startTask('CREATE_WEB2_SPACE');
        const inputCreateSpaceWeb2 = schemaCreateSpaceWeb2.parse({
          ...arg,
          web3SpaceId: web3SpaceIdResult,
          address: web3Executor,
        });
        const createSpaceInput: CreateSpaceInput = {
          ...inputCreateSpaceWeb2,
          logoUrl: uploadedFileUrls.logoUrl,
          leadImage: uploadedFileUrls.leadImage,
          ecosystemLogoUrlLight: uploadedFileUrls.ecosystemLogoUrlLight,
          ecosystemLogoUrlDark: uploadedFileUrls.ecosystemLogoUrlDark,
        };
        const draftCapitals = createSpaceInput.exchangeCapitals
          ? null
          : readExchangeCapitalsDraft();
        createdSpace = await web2.createSpace(
          draftCapitals
            ? { ...createSpaceInput, exchangeCapitals: draftCapitals }
            : createSpaceInput,
        );
        if (createSpaceInput.exchangeCapitals || draftCapitals) {
          clearExchangeCapitalsDraft();
        }
      } catch (error) {
        // The try is over without a saved Space: the slug is free for the next one.
        // Waited for, so that an immediate next try does not meet this hold.
        if (hold.release) await releaseSpaceSlug(slug, authToken);
        endSpaceSlugTry(slug);
        void mutate(spaceSlugExistsEndpoint(slug));
        throw error;
      }
      endSpaceSlugTry(slug);

      if (person?.address && createdSpace?.id) {
        try {
          await createEvent({
            type: 'joinSpace',
            referenceEntity: 'space',
            referenceId: createdSpace.id,
            parameters: { memberAddress: person.address },
          });
        } catch (createEventError) {
          // Space creation has already succeeded; avoid turning this into a hard failure.
          console.error(
            '[useCreateSpaceOrchestrator] Failed to create joinSpace event after successful space creation',
            {
              spaceId: createdSpace.id,
              memberAddress: person.address,
              error: createEventError,
            },
          );
        }
      }
      completeTask('CREATE_WEB2_SPACE');
    },
  );

  const errors = React.useMemo(() => {
    return [
      slugError,
      web2.errorCreateSpaceMutation,
      web3.errorCreateSpace,
      web3.errorWaitSpaceFromTransaction,
    ].filter(Boolean);
  }, [
    slugError,
    web2.errorCreateSpaceMutation,
    web3.errorCreateSpace,
    web3.errorWaitSpaceFromTransaction,
  ]);

  const reset = useCallback(() => {
    resetTasks();
    setSlugError(undefined);
    web2.resetCreateSpaceMutation();
    web3.resetCreateSpaceMutation();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    createSpace,
    space: {
      ...web2.createdSpace,
      ...web3.createdSpace,
    },
    taskState,
    currentAction,
    progress,
    isPending: progress > 0 && progress < 100,
    isError: errors.length > 0,
    errors,
  };
};
