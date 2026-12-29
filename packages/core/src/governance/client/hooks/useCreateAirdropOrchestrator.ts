'use client';

import React, { useCallback, useMemo } from 'react';
import useSWRMutation from 'swr/mutation';
import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';

import {
  schemaCreateAgreement,
  schemaCreateAgreementWeb2,
  schemaCreateAgreementFiles,
} from '../../validation';

import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import {
  useAirdropMutationsWeb3Rpc,
  AirdropAllocation,
} from './useAirdropMutations.web3.rpc';
import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';
import { requireOnChainProposal } from '../space-not-on-chain';
import {
  discardUnlinkedDocumentIfReverted,
  emptyPendingPostTxPublish,
  linkSubmittedProposalToDocument,
  requireSubmittedTxHash,
  retrySubmittedProposalAfterTx,
  runExclusivePostTxPublish,
  type PendingOnChainLink,
} from '../link-on-chain-proposal';

type CreateAirdropArg = z.infer<typeof schemaCreateAgreement> & {
  airdrop: AirdropAllocation[];
  web3SpaceId?: number;
};

type TaskName =
  | 'CREATE_WEB2_AGREEMENT'
  | 'CREATE_WEB3_AGREEMENT'
  | 'UPLOAD_FILES'
  | 'LINK_WEB2_AND_WEB3_AGREEMENT';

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

type ProgressAction =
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

/**
 * Reducer that tracks per-task status (and optional message) for the airdrop
 * creation flow, producing the next immutable {@link TaskState}.
 */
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

/**
 * Computes overall completion as a 0–100 percentage, counting done tasks fully
 * and in-progress tasks as half, clamped to the valid range.
 */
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

/**
 * Orchestrates creating an airdrop proposal end-to-end: the Web2 agreement, the
 * optional on-chain Web3 proposal, file uploads, and linking the two. Exposes
 * granular task state plus a `currentTask` identifier the UI localizes itself.
 *
 * @param params - Privy auth token and optional wagmi config (config presence
 *   enables the on-chain proposal step).
 * @returns Trigger, reset, aggregated agreement data, task/progress state, and flags.
 */
export const useCreateAirdropOrchestrator = ({
  authToken,
  config,
}: {
  authToken?: string | null;
  config?: Config;
}) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useAirdropMutationsWeb3Rpc({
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
  const [currentTask, setCurrentTask] = React.useState<TaskName | null>(null);
  const [pendingOnChainLink, setPendingOnChainLink] =
    React.useState<PendingOnChainLink | null>(null);
  const pendingPostTxPublish = React.useRef(emptyPendingPostTxPublish());
  const postTxPublishInFlight = React.useRef(false);
  const [linkedAgreement, setLinkedAgreement] = React.useState<unknown>(null);
  const activeTaskRef = React.useRef<TaskName | null>(null);

  const startTask = useCallback((taskName: TaskName) => {
    activeTaskRef.current = taskName;
    setCurrentTask(taskName);
    dispatch({ type: 'START_TASK', taskName });
  }, []);

  const completeTask = useCallback((taskName: TaskName) => {
    if (activeTaskRef.current === taskName) activeTaskRef.current = null;
    setCurrentTask((current) => (current === taskName ? null : current));
    dispatch({ type: 'COMPLETE_TASK', taskName });
  }, []);

  const errorTask = useCallback((taskName: TaskName, error: string) => {
    if (activeTaskRef.current === taskName) activeTaskRef.current = null;
    setCurrentTask((current) => (current === taskName ? null : current));
    dispatch({ type: 'SET_ERROR', taskName, message: error });
  }, []);

  const runLink = useCallback(
    async (pending: PendingOnChainLink) => {
      const result = await linkSubmittedProposalToDocument({
        pending,
        updateAgreementBySlug: web2.updateAgreementBySlug,
        onStart: () => startTask('LINK_WEB2_AND_WEB3_AGREEMENT'),
        onComplete: () => completeTask('LINK_WEB2_AND_WEB3_AGREEMENT'),
        onError: (message) =>
          errorTask('LINK_WEB2_AND_WEB3_AGREEMENT', message),
      });
      setLinkedAgreement(result);
      setPendingOnChainLink(null);
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      return result;
    },
    [completeTask, errorTask, startTask, web2.updateAgreementBySlug],
  );

  const resetTasks = useCallback(() => {
    activeTaskRef.current = null;
    setCurrentTask(null);
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createAirdrop } = useSWRMutation(
    'createAirdropOrchestration',
    async (_: string, { arg }: { arg: CreateAirdropArg }) => {
      requireOnChainProposal(config, arg.web3SpaceId);
      startTask('CREATE_WEB2_AGREEMENT');
      const inputWeb2 = schemaCreateAgreementWeb2.parse(arg);
      const createdAgreement = await web2.createAgreement(inputWeb2);
      completeTask('CREATE_WEB2_AGREEMENT');

      const web2Slug = createdAgreement?.slug ?? web2.createdAgreement?.slug;
      if (!web2Slug) {
        throw new Error('Agreement slug missing after create');
      }
      const web3SpaceId = arg.web3SpaceId;

      let chainSubmitted = false;
      let submittedLink: PendingOnChainLink | null = null;
      let filesDone = false;
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      try {
        if (config && typeof web3SpaceId === 'number') {
          startTask('CREATE_WEB3_AGREEMENT');
          const txHash = requireSubmittedTxHash(
            await web3.createAirdrop({
              spaceId: web3SpaceId,
              airdrop: arg.airdrop,
            }),
          );
          chainSubmitted = true;
          submittedLink = { slug: web2Slug, txHash };
          setPendingOnChainLink(submittedLink);
          postTxPublishInFlight.current = true;
          completeTask('CREATE_WEB3_AGREEMENT');
        } else {
          // Web3 is intentionally skipped (Web2-only flow); mark the task as
          // done so progress can still reach 100% and linking can proceed.
          completeTask('CREATE_WEB3_AGREEMENT');
        }
        const files = schemaCreateAgreementFiles.parse(arg);
        pendingPostTxPublish.current.files = files;
        if (agreementHasMediaToUpload(files)) {
          startTask('UPLOAD_FILES');
          await agreementFiles.upload(files, web2Slug);
          completeTask('UPLOAD_FILES');
        } else {
          startTask('UPLOAD_FILES');
          completeTask('UPLOAD_FILES');
        }
        filesDone = true;
        if (submittedLink) {
          await runLink(submittedLink);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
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
          errorTask(activeTaskRef.current ?? 'CREATE_WEB3_AGREEMENT', message);
          try {
            await web2.deleteAgreementBySlug({ slug: web2Slug });
          } catch {
            // ignore cleanup failure; preserve the original error below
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

  const errors = useMemo(
    () =>
      [web2.errorCreateAgreementMutation, web3.errorCreateAirdrop].filter(
        Boolean,
      ),
    [web2, web3],
  );

  const reset = useCallback(() => {
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetCreateAirdropMutation();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    createAirdrop,
    retryLink,
    pendingOnChainLink,
    agreement: {
      ...web2.createdAgreement,
      ...web3.createdAirdrop,
      ...(linkedAgreement && typeof linkedAgreement === 'object'
        ? linkedAgreement
        : {}),
    },
    taskState,
    /** i18n: map with AgreementFlow.createAirdropProgress */
    currentTask,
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
