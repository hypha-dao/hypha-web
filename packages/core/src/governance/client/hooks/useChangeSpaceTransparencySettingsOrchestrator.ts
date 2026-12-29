'use client';

import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';
import React, { useCallback } from 'react';

import { useChangeSpaceTransparencySettingsMutationsWeb3Rpc } from './useChangeSpaceTransparencySettingsMutations.web3.rpc';
import useSWRMutation from 'swr/mutation';
import {
  schemaCreateAgreementWeb2,
  schemaCreateAgreementFiles,
  schemaChangeSpaceTransparencySettings,
} from '../../validation';
import {
  useAgreementFileUploads,
  agreementMediaUpdate,
  useAgreementMutationsWeb2Rsc,
} from '.';

import {
  discardUnlinkedDocumentIfReverted,
  emptyPendingPostTxPublish,
  linkSubmittedProposalToDocument,
  requireSubmittedTxHash,
  retrySubmittedProposalAfterTx,
  runExclusivePostTxPublish,
  type PendingOnChainLink,
} from '../link-on-chain-proposal';

type UseChangeSpaceTransparencySettingsOrchestratorInput = {
  authToken?: string | null;
  config?: Config;
};

type TaskName =
  | 'CREATE_WEB2_CHANGE_SPACE_TRANSPARENCY_SETTINGS'
  | 'CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS'
  | 'UPLOAD_FILES'
  | 'LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS';

type TaskState = {
  [K in TaskName]: {
    status: TaskStatus;
    message?: string;
  };
};

enum TaskStatus {
  IDLE = 'idle',
  IS_PENDING = 'isPending',
  IS_DONE = 'isDone',
  ERROR = 'error',
}

const taskActionDescriptions: Record<TaskName, string> = {
  CREATE_WEB2_CHANGE_SPACE_TRANSPARENCY_SETTINGS:
    'Creating Web2 change space transparency settings...',
  CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS:
    'Creating Web3 change space transparency settings...',
  UPLOAD_FILES: 'Uploading Agreement Files...',
  LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS:
    'Linking Web2 and Web3 change space transparency settings',
};

type ProgressAction =
  | { type: 'START_TASK'; taskName: TaskName; message?: string }
  | { type: 'COMPLETE_TASK'; taskName: TaskName; message?: string }
  | { type: 'SET_ERROR'; taskName: TaskName; message: string }
  | { type: 'RESET' };

const initialTaskState: TaskState = {
  CREATE_WEB2_CHANGE_SPACE_TRANSPARENCY_SETTINGS: { status: TaskStatus.IDLE },
  CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS: { status: TaskStatus.IDLE },
  UPLOAD_FILES: { status: TaskStatus.IDLE },
  LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS: {
    status: TaskStatus.IDLE,
  },
};

const progressStateReducer = (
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
    (t) => t.status === TaskStatus.IS_DONE,
  ).length;
  const inProgressTasks =
    taskList.filter((t) => t.status === TaskStatus.IS_PENDING).length * 0.5;
  const progress = ((completedTasks + inProgressTasks) / totalTasks) * 100;
  return Math.min(100, Math.max(0, Math.round(progress)));
};

type CreateChangeSpaceTransparencySettingsArg = z.infer<
  typeof schemaChangeSpaceTransparencySettings
> & {
  web3SpaceId?: number;
};

export const useChangeSpaceTransparencySettingsOrchestrator = ({
  authToken,
  config,
}: UseChangeSpaceTransparencySettingsOrchestratorInput) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useChangeSpaceTransparencySettingsMutationsWeb3Rpc({
    proposalSlug: web2.createdAgreement?.slug,
  });
  const agreementFiles = useAgreementFileUploads(
    authToken,
    (uploadedFiles, slug) => {
      return web2.updateAgreementBySlug({
        slug: slug ?? '',
        ...agreementMediaUpdate(uploadedFiles),
      });
    },
  );

  const [taskState, dispatch] = React.useReducer(
    progressStateReducer,
    initialTaskState,
  );
  const progress = computeProgress(taskState);
  const [currentAction, setCurrentAction] = React.useState<string>();
  const [pendingOnChainLink, setPendingOnChainLink] =
    React.useState<PendingOnChainLink | null>(null);
  const pendingPostTxPublish = React.useRef(emptyPendingPostTxPublish());
  const postTxPublishInFlight = React.useRef(false);
  const [linkedAgreement, setLinkedAgreement] = React.useState<unknown>(null);

  const startTask = useCallback((taskName: TaskName) => {
    const action = taskActionDescriptions[taskName];
    setCurrentAction(action);
    dispatch({ type: 'START_TASK', taskName, message: action });
  }, []);

  const completeTask = useCallback(
    (taskName: TaskName) => {
      if (currentAction === taskActionDescriptions[taskName])
        setCurrentAction(undefined);
      dispatch({ type: 'COMPLETE_TASK', taskName });
    },
    [currentAction],
  );

  const errorTask = useCallback(
    (taskName: TaskName, error: string) => {
      if (currentAction === taskActionDescriptions[taskName])
        setCurrentAction(undefined);
      dispatch({ type: 'SET_ERROR', taskName, message: error });
    },
    [currentAction],
  );

  const runLink = useCallback(
    async (pending: PendingOnChainLink) => {
      const result = await linkSubmittedProposalToDocument({
        pending,
        updateAgreementBySlug: web2.updateAgreementBySlug,
        onStart: () =>
          startTask('LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS'),
        onComplete: () =>
          completeTask('LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS'),
        onError: (message) =>
          errorTask(
            'LINK_WEB2_AND_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS',
            message,
          ),
      });
      setLinkedAgreement(result);
      setPendingOnChainLink(null);
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      return result;
    },
    [completeTask, errorTask, startTask, web2.updateAgreementBySlug],
  );

  const resetTasks = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createChangeSpaceTransparencySettings } = useSWRMutation(
    'createChangeSpaceTransparencySettingsOrchestration',
    async (_, { arg }: { arg: CreateChangeSpaceTransparencySettingsArg }) => {
      startTask('CREATE_WEB2_CHANGE_SPACE_TRANSPARENCY_SETTINGS');
      const inputWeb2 = schemaCreateAgreementWeb2.parse({
        ...arg,
        spaceDiscoverability: undefined,
        spaceActivityAccess: undefined,
        web3SpaceId: undefined,
      });
      const createdAgreement = await web2.createAgreement(inputWeb2);
      completeTask('CREATE_WEB2_CHANGE_SPACE_TRANSPARENCY_SETTINGS');

      const web2Slug = createdAgreement?.slug;
      if (!web2Slug) {
        throw new Error('Agreement slug missing after create');
      }
      const web3SpaceId = arg.web3SpaceId;
      const spaceDiscoverability = arg.spaceDiscoverability;
      const spaceActivityAccess = arg.spaceActivityAccess;

      let chainSubmitted = false;
      let submittedLink: PendingOnChainLink | null = null;
      let filesDone = false;
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      try {
        if (config) {
          if (typeof web3SpaceId !== 'number') {
            throw new Error(
              'web3SpaceId is required for web3 proposal creation',
            );
          }
          if (typeof spaceDiscoverability !== 'number') {
            throw new Error(
              'spaceDiscoverability is required for web3 proposal creation',
            );
          }
          if (typeof spaceActivityAccess !== 'number') {
            throw new Error(
              'spaceActivityAccess is required for web3 proposal creation',
            );
          }
          startTask('CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS');
          const txHash = requireSubmittedTxHash(
            await web3.createChangeSpaceTransparencySettings({
              spaceId: web3SpaceId,
              spaceDiscoverability: spaceDiscoverability,
              spaceActivityAccess: spaceActivityAccess,
            }),
          );
          chainSubmitted = true;
          submittedLink = { slug: web2Slug, txHash };
          setPendingOnChainLink(submittedLink);
          postTxPublishInFlight.current = true;
          completeTask('CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS');
        }

        startTask('UPLOAD_FILES');
        const inputFiles = schemaCreateAgreementFiles.parse(arg);
        pendingPostTxPublish.current.files = inputFiles;
        await agreementFiles.upload(inputFiles, web2Slug);
        completeTask('UPLOAD_FILES');
        filesDone = true;
        if (submittedLink) {
          await runLink(submittedLink);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to save proposal media';
        if (
          await discardUnlinkedDocumentIfReverted({
            error: err,
            slug: web2Slug,
            deleteAgreementBySlug: web2.deleteAgreementBySlug,
            clearPending: () => {
              pendingPostTxPublish.current = emptyPendingPostTxPublish();
              setPendingOnChainLink(null);
            },
          })
        ) {
          throw err;
        }
        if (!chainSubmitted) {
          errorTask('CREATE_WEB3_CHANGE_SPACE_TRANSPARENCY_SETTINGS', message);
          if (web2Slug) {
            await web2.deleteAgreementBySlug({ slug: web2Slug });
          }
        } else if (!filesDone) {
          pendingPostTxPublish.current.uploadFailed = true;
          errorTask('UPLOAD_FILES', message);
        }
        throw err;
      } finally {
        postTxPublishInFlight.current = false;
      }
    },
  );

  const retryLink = useCallback(async () => {
    if (!pendingOnChainLink) {
      throw new Error('No submitted transaction to link');
    }
    return runExclusivePostTxPublish({
      inFlight: postTxPublishInFlight,
      run: async () => {
        try {
          return await retrySubmittedProposalAfterTx({
            pendingLink: pendingOnChainLink,
            pendingFiles: pendingPostTxPublish,
            upload: agreementFiles.upload,
            runLink,
            onUploadStart: () => startTask('UPLOAD_FILES'),
            onUploadComplete: () => completeTask('UPLOAD_FILES'),
            onUploadError: (message) => errorTask('UPLOAD_FILES', message),
          });
        } catch (err) {
          await discardUnlinkedDocumentIfReverted({
            error: err,
            slug: pendingOnChainLink.slug,
            deleteAgreementBySlug: web2.deleteAgreementBySlug,
            clearPending: () => {
              pendingPostTxPublish.current = emptyPendingPostTxPublish();
              setPendingOnChainLink(null);
            },
          });
          throw err;
        }
      },
    });
  }, [
    agreementFiles.upload,
    completeTask,
    errorTask,
    pendingOnChainLink,
    runLink,
    startTask,
    web2.deleteAgreementBySlug,
  ]);

  const errors = React.useMemo(() => {
    return [
      web2.errorCreateAgreementMutation,
      web3.errorChangeSpaceTransparencySettings,
    ].filter(Boolean);
  }, [web2, web3]);

  const reset = useCallback(() => {
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetChangeSpaceTransparencySettings();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    createChangeSpaceTransparencySettings,
    retryLink,
    pendingOnChainLink,
    changeSpaceTransparencySettings: {
      ...web2.createdAgreement,
      ...web3.changeSpaceTransparencySettingsData,
      ...(linkedAgreement && typeof linkedAgreement === 'object'
        ? linkedAgreement
        : {}),
    },
    taskState,
    currentAction,
    progress,
    isPending:
      progress > 0 &&
      progress < 100 &&
      !Object.values(taskState).some(
        (task) => task.status === TaskStatus.ERROR,
      ),
    isError:
      errors.length > 0 ||
      Object.values(taskState).some((task) => task.status === TaskStatus.ERROR),
    errors,
  };
};
