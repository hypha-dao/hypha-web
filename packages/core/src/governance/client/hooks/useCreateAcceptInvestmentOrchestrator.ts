'use client';

import React, { useCallback, useMemo } from 'react';
import useSWRMutation from 'swr/mutation';
import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';

import {
  schemaCreateAgreementWeb2,
  schemaCreateAgreementFiles,
  schemaAcceptInvestment,
} from '../../validation';

import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import { useAcceptInvestmentMutationsWeb3Rpc } from './useAcceptInvestmentMutations.web3.rpc';
import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';
import {
  appendHyphaInvestmentFormMarker,
  type HyphaInvestmentFormPayloadV1,
} from '../escrow';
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

type CreateAcceptInvestmentArg = z.infer<typeof schemaAcceptInvestment> & {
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

const taskActionDescriptions: Record<TaskName, string> = {
  CREATE_WEB2_AGREEMENT: 'Creating Web2 agreement...',
  CREATE_WEB3_AGREEMENT: 'Creating Web3 agreement...',
  UPLOAD_FILES: 'Uploading Agreement Files...',
  LINK_WEB2_AND_WEB3_AGREEMENT: 'Linking Web2 and Web3 agreements',
};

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

export const useCreateAcceptInvestmentOrchestrator = ({
  authToken,
  config,
}: {
  authToken?: string | null;
  config?: Config;
}) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useAcceptInvestmentMutationsWeb3Rpc({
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
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createAcceptInvestment } = useSWRMutation(
    'createAcceptInvestmentOrchestration',
    async (_: string, { arg }: { arg: CreateAcceptInvestmentArg }) => {
      requireOnChainProposal(config, arg.web3SpaceId);
      if (
        arg.investorSendLegs.length !== 1 ||
        arg.spaceReceiveLegs.length !== 1
      ) {
        throw new Error('Investment legs are incomplete');
      }

      const markerPayload: HyphaInvestmentFormPayloadV1 = {
        version: 1,
        investorAddress: arg.recipient,
        investorSendLegs: arg.investorSendLegs,
        spaceReceiveLegs: arg.spaceReceiveLegs.map(({ amount, token }) => ({
          amount,
          token,
        })),
      };
      const descriptionWithMarker = appendHyphaInvestmentFormMarker(
        arg.description,
        markerPayload,
      );

      startTask('CREATE_WEB2_AGREEMENT');
      const inputWeb2 = schemaCreateAgreementWeb2.parse({
        title: arg.title,
        description: descriptionWithMarker,
        slug: arg.slug,
        creatorId: arg.creatorId,
        spaceId: arg.spaceId,
        label: 'Investment',
      });
      const createAgreement = await web2.createAgreement(inputWeb2);
      completeTask('CREATE_WEB2_AGREEMENT');

      const web2Slug = createAgreement?.slug ?? web2.createdAgreement?.slug;
      if (!web2Slug) {
        throw new Error('Agreement slug missing after create');
      }
      const web3SpaceId = arg.web3SpaceId;
      let createdOnChain = false;

      let chainSubmitted = false;
      let submittedLink: PendingOnChainLink | null = null;
      let filesDone = false;
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      try {
        if (config && typeof web3SpaceId === 'number') {
          startTask('CREATE_WEB3_AGREEMENT');
          const txHash = requireSubmittedTxHash(
            await web3.createAcceptInvestment({
              spaceId: web3SpaceId,
              investorAddress: arg.recipient as `0x${string}`,
              investorSendLegs: arg.investorSendLegs.map((leg) => ({
                token: leg.token as `0x${string}`,
                amount: leg.amount,
              })),
              spaceReceiveLegs: arg.spaceReceiveLegs.map((leg) => ({
                token: leg.token as `0x${string}`,
                amount: leg.amount,
              })),
            }),
          );
          chainSubmitted = true;
          submittedLink = { slug: web2Slug, txHash };
          setPendingOnChainLink(submittedLink);
          postTxPublishInFlight.current = true;
          createdOnChain = true;
          completeTask('CREATE_WEB3_AGREEMENT');
        } else if (config) {
          // Web2-only path: mark Web3 task as complete to keep task progress balanced
          startTask('CREATE_WEB3_AGREEMENT');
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
          errorTask('CREATE_WEB3_AGREEMENT', message);
          if (web2Slug && !createdOnChain) {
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

  const errors = useMemo(
    () =>
      [
        web2.errorCreateAgreementMutation,
        web3.errorCreateAcceptInvestment,
      ].filter(Boolean),
    [web2, web3],
  );

  const reset = useCallback(() => {
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetCreateAcceptInvestmentMutation();
  }, [resetTasks, web2, web3]);

  const isPending =
    ((progress > 0 && progress < 100) ||
      Object.values(taskState).some(
        (t) => t.status === TaskStatus.IS_PENDING,
      )) &&
    !Object.values(taskState).some((t) => t.status === TaskStatus.ERROR);

  return {
    reset,
    createAcceptInvestment: createAcceptInvestment,
    retryLink,
    pendingOnChainLink,
    agreement: {
      ...web2.createdAgreement,
      ...web3.createdAcceptInvestment,
      ...(linkedAgreement && typeof linkedAgreement === 'object'
        ? linkedAgreement
        : {}),
    },
    taskState,
    currentAction,
    progress,
    isPending,
    isError:
      errors.length > 0 ||
      Object.values(taskState).some((task) => task.status === TaskStatus.ERROR),
    errors,
  };
};
