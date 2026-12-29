'use client';

import useSWRMutation from 'swr/mutation';
import { useCallback, useMemo, useReducer, useRef, useState } from 'react';
import { z } from 'zod';
import { produce } from 'immer';

import { useActivateSpacesMutationsWeb3Rpc } from './useActivateSpacesMutations.web3.rsc';
import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';
import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import {
  schemaActivateSpaces,
  schemaCreateAgreementFiles,
  schemaCreateAgreementWeb2,
  HYPHA_PRICE_USD,
} from '@hypha-platform/core/client';
import { Config } from '@wagmi/core';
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

type TaskName =
  | 'CREATE_WEB2_AGREEMENT'
  | 'CREATE_WEB3_ACTIVATION'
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
  CREATE_WEB3_ACTIVATION: 'Processing space activation...',
  UPLOAD_FILES: 'Uploading Files...',
  LINK_WEB2_AND_WEB3_AGREEMENT: 'Linking Web2 and Web3 agreements',
};

const initialTaskState: TaskState = {
  CREATE_WEB2_AGREEMENT: { status: TaskStatus.IDLE },
  CREATE_WEB3_ACTIVATION: { status: TaskStatus.IDLE },
  UPLOAD_FILES: { status: TaskStatus.IDLE },
  LINK_WEB2_AND_WEB3_AGREEMENT: { status: TaskStatus.IDLE },
};

type ProgressAction =
  | { type: 'START_TASK'; taskName: TaskName; message?: string }
  | { type: 'COMPLETE_TASK'; taskName: TaskName; message?: string }
  | { type: 'SET_ERROR'; taskName: TaskName; message: string }
  | { type: 'RESET' };

const progressStateReducer = (
  state: TaskState,
  action: ProgressAction,
): TaskState =>
  produce(state, (draft) => {
    switch (action.type) {
      case 'START_TASK':
        draft[action.taskName].status = TaskStatus.IS_PENDING;
        draft[action.taskName].message = action.message;
        break;
      case 'COMPLETE_TASK':
        draft[action.taskName].status = TaskStatus.IS_DONE;
        draft[action.taskName].message = action.message;
        break;
      case 'SET_ERROR':
        draft[action.taskName].status = TaskStatus.ERROR;
        draft[action.taskName].message = action.message;
        break;
      case 'RESET':
        return initialTaskState;
    }
  });

const computeProgress = (tasks: TaskState): number => {
  const all = Object.values(tasks);
  const done = all.filter((t) => t.status === TaskStatus.IS_DONE).length;
  const pending = all.filter((t) => t.status === TaskStatus.IS_PENDING).length;
  return Math.round(((done + pending * 0.5) / all.length) * 100);
};

type ActivateSpacesArg = z.infer<typeof schemaActivateSpaces> & {
  spaceId: number;
  web3SpaceId: number;
};

export const useActivateSpacesOrchestrator = ({
  authToken,
  config,
}: {
  authToken?: string | null;
  config?: Config;
}) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useActivateSpacesMutationsWeb3Rpc({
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

  const [taskState, dispatch] = useReducer(
    progressStateReducer,
    initialTaskState,
  );
  const [currentAction, setCurrentAction] = useState<string>();
  const [pendingOnChainLink, setPendingOnChainLink] =
    useState<PendingOnChainLink | null>(null);
  const pendingPostTxPublish = useRef(emptyPendingPostTxPublish());
  const postTxPublishInFlight = useRef(false);
  const [linkedAgreement, setLinkedAgreement] = useState<unknown>(null);

  const progress = computeProgress(taskState);

  const startTask = useCallback((taskName: TaskName) => {
    const message = taskActionDescriptions[taskName];
    setCurrentAction(message);
    dispatch({ type: 'START_TASK', taskName, message });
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

  const { trigger: activateSpaces } = useSWRMutation(
    'activateSpacesOrchestration',
    async (_: string, { arg }: { arg: ActivateSpacesArg }) => {
      requireOnChainProposal(config, arg.web3SpaceId);
      startTask('CREATE_WEB2_AGREEMENT');
      const inputWeb2 = schemaCreateAgreementWeb2.parse({
        ...arg,
        spaceId: arg.spaceId,
      });
      const createdAgreement = await web2.createAgreement(inputWeb2);
      completeTask('CREATE_WEB2_AGREEMENT');

      const web2Slug = createdAgreement?.slug;
      if (!web2Slug) {
        throw new Error('Agreement slug missing after create');
      }

      let chainSubmitted = false;
      let submittedLink: PendingOnChainLink | null = null;
      let filesDone = false;
      pendingPostTxPublish.current = emptyPendingPostTxPublish();
      try {
        if (config) {
          startTask('CREATE_WEB3_ACTIVATION');
          const HYPHA_PER_MONTH = 44;
          const breakdown = arg.spaces.map(({ spaceId, months }) => ({
            spaceId,
            hypha: months * HYPHA_PER_MONTH,
            usdc: months * HYPHA_PER_MONTH * HYPHA_PRICE_USD,
          }));
          const spaceIds = breakdown.map((b) => b.spaceId);
          const amounts =
            arg.paymentToken === 'USDC'
              ? breakdown.map((b) => b.usdc)
              : breakdown.map((b) => b.hypha);
          const txHash = requireSubmittedTxHash(
            await web3.activateInSpaces({
              spaceIds,
              amounts,
              paymentToken: arg.paymentToken,
              spaceId: arg.web3SpaceId,
            }),
          );
          chainSubmitted = true;
          submittedLink = { slug: web2Slug, txHash };
          setPendingOnChainLink(submittedLink);
          postTxPublishInFlight.current = true;
          completeTask('CREATE_WEB3_ACTIVATION');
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
          errorTask('CREATE_WEB3_ACTIVATION', message);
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

  const errors = useMemo(
    () =>
      [web2.errorCreateAgreementMutation, web3.activateError].filter(Boolean),
    [web2, web3],
  );

  const reset = useCallback(() => {
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetActivateMutation();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    activateSpaces,
    retryLink,
    pendingOnChainLink,
    agreement: {
      ...web2.createdAgreement,
      ...web3.activationData,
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
