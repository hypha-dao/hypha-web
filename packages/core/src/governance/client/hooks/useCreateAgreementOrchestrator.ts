'use client';

import useSWR from 'swr';
import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';
import React, { useCallback } from 'react';

import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import { useAgreementMutationsWeb3Rpc } from './useAgreementMutations.web3.rsc';
import {
  StaleDeploymentError,
  isStaleClientBundleError,
  type StaleAgreementRef,
} from '../stale-deployment';
import useSWRMutation from 'swr/mutation';
import {
  schemaCreateAgreement,
  schemaCreateAgreementFiles,
} from '../../validation';
import { parseCreateAgreementWeb2 } from '../../parse-create-agreement-web2';
import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';

type UseCreateAgreementOrchestratorInput = {
  authToken?: string | null;
  config?: Config;
  /** Space Memory publish: persist document + files only (no on-chain proposal). */
  skipWeb3Proposal?: boolean;
  /** Override default progress copy (e.g. Space Memory upload label). */
  taskActionLabels?: Partial<Record<TaskName, string>>;
};

export type TaskName =
  | 'CREATE_WEB2_AGREEMENT'
  | 'CREATE_WEB3_AGREEMENT'
  | 'UPLOAD_FILES'
  | 'LINK_WEB2_AND_WEB3_AGREEMENT';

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
  CREATE_WEB2_AGREEMENT: 'Creating Web2 agreement...',
  CREATE_WEB3_AGREEMENT: 'Creating Web3 agreement...',
  UPLOAD_FILES: 'Uploading Agreement Files...',
  LINK_WEB2_AND_WEB3_AGREEMENT: 'Linking Web2 and Web3 agreements',
};

export type ProgressAction =
  | { type: 'START_TASK'; taskName: TaskName; message?: string }
  | { type: 'COMPLETE_TASK'; taskName: TaskName; message?: string }
  | { type: 'SET_ERROR'; taskName: TaskName; message: string }
  | { type: 'RESET' };

const initialTaskState: TaskState = {
  CREATE_WEB2_AGREEMENT: { status: TaskStatus.IDLE },
  CREATE_WEB3_AGREEMENT: { status: TaskStatus.IDLE },
  UPLOAD_FILES: { status: TaskStatus.IDLE },
  LINK_WEB2_AND_WEB3_AGREEMENT: { status: TaskStatus.IDLE },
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

const computeProgress = (
  tasks: TaskState,
  skipWeb3Proposal: boolean,
): number => {
  const taskList = skipWeb3Proposal
    ? [tasks.CREATE_WEB2_AGREEMENT, tasks.UPLOAD_FILES]
    : Object.values(tasks);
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

export const useCreateAgreementOrchestrator = ({
  authToken,
  config,
  skipWeb3Proposal = false,
  taskActionLabels,
}: UseCreateAgreementOrchestratorInput) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useAgreementMutationsWeb3Rpc({
    proposalSlug: web2.createdAgreement?.slug,
  });
  const agreementFiles = useAgreementFileUploads(
    authToken,
    (uploadedFiles, slug) => {
      web2.updateAgreementBySlug({
        slug: slug ?? '',
        ...agreementMediaUpdate(uploadedFiles),
      });
    },
  );

  const [taskState, dispatch] = React.useReducer(
    progressStateReducer,
    initialTaskState,
  );
  const progress = computeProgress(taskState, skipWeb3Proposal);
  const [currentAction, setCurrentAction] = React.useState<string>();

  const getTaskActionLabel = useCallback(
    (taskName: TaskName) =>
      taskActionLabels?.[taskName] ?? taskActionDescriptions[taskName],
    [taskActionLabels],
  );

  const startTask = useCallback(
    (taskName: TaskName) => {
      const action = getTaskActionLabel(taskName);
      setCurrentAction(action);
      dispatch({ type: 'START_TASK', taskName, message: action });
    },
    [getTaskActionLabel],
  );

  const completeTask = useCallback(
    (taskName: TaskName) => {
      const action = getTaskActionLabel(taskName);
      if (currentAction === action) setCurrentAction(undefined);
      dispatch({ type: 'COMPLETE_TASK', taskName });
    },
    [currentAction, getTaskActionLabel],
  );

  const errorTask = useCallback(
    (taskName: TaskName, error: string) => {
      const action = getTaskActionLabel(taskName);
      if (currentAction === action) setCurrentAction(undefined);
      dispatch({ type: 'SET_ERROR', taskName, message: error });
    },
    [currentAction, getTaskActionLabel],
  );

  const resetTasks = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createAgreement } = useSWRMutation(
    'createAgreementOrchestration',
    async (_, { arg }: { arg: z.infer<typeof schemaCreateAgreement> }) => {
      startTask('CREATE_WEB2_AGREEMENT');
      const inputCreateAgreementWeb2 = parseCreateAgreementWeb2(arg);
      let createdAgreement: Awaited<ReturnType<typeof web2.createAgreement>>;
      try {
        createdAgreement = await web2.createAgreement(inputCreateAgreementWeb2);
      } catch (err) {
        if (isStaleClientBundleError(err)) {
          throw new StaleDeploymentError(null);
        }
        throw err;
      }
      completeTask('CREATE_WEB2_AGREEMENT');

      let web3ProposalResult = undefined;
      const web2Slug = createdAgreement?.slug ?? web2.createdAgreement?.slug;
      const web3SpaceId = arg.web3SpaceId;
      const extraTransactions = (arg as any).extraTransactions as
        | ReadonlyArray<{
            target: `0x${string}`;
            value?: bigint | number;
            data: `0x${string}`;
          }>
        | undefined;
      try {
        if (config && !skipWeb3Proposal) {
          if (typeof web3SpaceId !== 'number') {
            throw new Error(
              'web3SpaceId is required for web3 proposal creation',
            );
          }
          startTask('CREATE_WEB3_AGREEMENT');
          web3ProposalResult = await web3.createAgreement({
            spaceId: web3SpaceId,
            ...(extraTransactions && extraTransactions.length > 0
              ? { extraTransactions }
              : {}),
          });
          completeTask('CREATE_WEB3_AGREEMENT');
        }

        const hasFileUrls =
          (typeof (arg as any).leadImage === 'string' &&
            (arg as any).leadImage) ||
          (typeof (arg as any).videoUrl === 'string' &&
            (arg as any).videoUrl.trim()) ||
          ((arg as any).attachments &&
            Array.isArray((arg as any).attachments) &&
            (arg as any).attachments.length > 0 &&
            (arg as any).attachments[0] instanceof File === false);

        let filesToUpload = null;
        if (!hasFileUrls) {
          try {
            filesToUpload = schemaCreateAgreementFiles.parse(arg);
          } catch (e) {
            filesToUpload = null;
          }
        }

        if (filesToUpload && agreementHasMediaToUpload(filesToUpload)) {
          startTask('UPLOAD_FILES');
          await agreementFiles.upload(filesToUpload, web2Slug);
          completeTask('UPLOAD_FILES');
        } else if (hasFileUrls) {
          startTask('UPLOAD_FILES');
          await agreementFiles.upload(
            {
              leadImage: (arg as any).leadImage,
              attachments: (arg as any).attachments,
              videoUrl: (arg as any).videoUrl,
            } as any,
            web2Slug,
          );
          completeTask('UPLOAD_FILES');
        } else {
          startTask('UPLOAD_FILES');
          completeTask('UPLOAD_FILES');
        }
      } catch (err) {
        const agreementRef: StaleAgreementRef | null =
          typeof createdAgreement?.id === 'number'
            ? {
                id: createdAgreement.id,
                slug: createdAgreement.slug ?? web2Slug ?? null,
              }
            : null;
        if (isStaleClientBundleError(err)) {
          // The Web2 row already exists. Deleting it is another Server
          // Action from the same stale tab, so leave it for the retry.
          throw new StaleDeploymentError(agreementRef);
        }
        if (web2Slug) {
          await web2.deleteAgreementBySlug({ slug: web2Slug });
        }
        throw err;
      }
      return createdAgreement;
    },
  );

  const { data: updatedWeb2Agreement } = useSWR(
    !skipWeb3Proposal &&
      web2.createdAgreement?.slug &&
      taskState.UPLOAD_FILES.status === TaskStatus.IS_DONE &&
      (!config || taskState.CREATE_WEB3_AGREEMENT.status === TaskStatus.IS_DONE)
      ? [
          web2.createdAgreement.slug,
          web3.createdAgreement?.proposalId,
          'linkingWeb2AndWeb3',
        ]
      : null,
    async ([slug, web3ProposalId]) => {
      try {
        startTask('LINK_WEB2_AND_WEB3_AGREEMENT');
        const result = await web2.updateAgreementBySlug({
          slug,
          web3ProposalId: web3ProposalId ? Number(web3ProposalId) : undefined,
        });
        completeTask('LINK_WEB2_AND_WEB3_AGREEMENT');
        return result;
      } catch (error) {
        if (error instanceof Error) {
          errorTask('LINK_WEB2_AND_WEB3_AGREEMENT', error.message);
        }
        throw error;
      }
    },
    {
      revalidateOnMount: true,
      shouldRetryOnError: false,
    },
  );

  const errors = React.useMemo(() => {
    return [
      web2.errorCreateAgreementMutation,
      web3.errorCreateAgreement,
      web3.errorWaitAgreementFromTransaction,
    ].filter(Boolean);
  }, [
    web2.errorCreateAgreementMutation,
    web3.errorCreateAgreement,
    web3.errorWaitAgreementFromTransaction,
  ]);

  const reset = useCallback(() => {
    setCurrentAction(undefined);
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetCreateAgreementMutation();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    createAgreement,
    updateAgreementBySlug: web2.updateAgreementBySlug,
    agreement: {
      ...web2.createdAgreement,
      ...web3.createdAgreement,
      ...updatedWeb2Agreement,
    },
    taskState,
    currentAction,
    progress,
    isPending: progress > 0 && progress < 100,
    isError: errors.length > 0,
    errors,
  };
};
