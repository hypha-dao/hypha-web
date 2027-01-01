'use client';

import React, { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import useSWRMutation from 'swr/mutation';
import { Config } from '@wagmi/core';
import { z } from 'zod';
import { produce } from 'immer';

import {
  schemaCreateAgreement,
  schemaCreateAgreementWeb2,
  schemaCreateAgreementFiles,
} from '../../validation';
import {
  CORE_CONTRIBUTOR_DOCUMENT_LABEL,
  frequencyFromCompensationPeriod,
} from '../../../space-core-contributors/constants';
import type { CreateCoreContributorRoleInput } from '../../../space-core-contributors/validation';
import { createCoreContributorRoleAction } from '@hypha-platform/core/space-core-contributors/server/actions';

import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';
import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import { useAgreementMutationsWeb3Rpc } from './useAgreementMutations.web3.rsc';
import { requireOnChainProposal } from '../space-not-on-chain';
import { persistedWeb3ProposalIdFrom } from '../../web3-proposal-id';
import {
  isLiveUploadAttempt,
  planCoreContributorReset,
} from './core-contributor-reset';

type CreateCoreContributorArg = z.infer<typeof schemaCreateAgreement> & {
  web3SpaceId?: number;
  recipient: string;
  roleTitle: string;
  durationValue: number;
  durationUnit: CreateCoreContributorRoleInput['durationUnit'];
  timeCommitmentPercent: number;
  frequency?: CreateCoreContributorRoleInput['frequency'];
  compensationPeriod?: CreateCoreContributorRoleInput['compensationPeriod'];
  payouts: { amount: string; token: string }[];
  responsibilities: { text: string }[];
};

type TaskName =
  | 'CREATE_WEB2_AGREEMENT'
  | 'CREATE_ROLE'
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
  CREATE_ROLE: 'Saving core contributor role...',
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
  CREATE_ROLE: { status: TaskStatus.IDLE },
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

export const useCreateCoreContributorOrchestrator = ({
  authToken,
  config,
}: {
  authToken?: string | null;
  config?: Config;
}) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web3 = useAgreementMutationsWeb3Rpc({
    proposalSlug: web2.createdAgreement?.slug,
  });
  const createdWeb2Ref = React.useRef<{ slug?: string; id?: number }>({});
  const roleSavedRef = React.useRef(false);
  const linkSucceededRef = React.useRef(false);
  const lastFilesRef = React.useRef<z.infer<
    typeof schemaCreateAgreementFiles
  > | null>(null);
  const uploadAttemptRef = React.useRef(0);
  const [linkedWeb3ProposalId, setLinkedWeb3ProposalId] = React.useState<
    number | undefined
  >();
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

  const resetTasks = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createCoreContributor } = useSWRMutation(
    'createCoreContributorOrchestration',
    async (_: string, { arg }: { arg: CreateCoreContributorArg }) => {
      requireOnChainProposal(config, arg.web3SpaceId);
      const inputWeb2 = schemaCreateAgreementWeb2.parse({
        ...arg,
        label: CORE_CONTRIBUTOR_DOCUMENT_LABEL,
      });

      if (createdWeb2Ref.current.id == null) {
        startTask('CREATE_WEB2_AGREEMENT');
        const createdAgreement = await web2.createAgreement(inputWeb2);
        completeTask('CREATE_WEB2_AGREEMENT');
        createdWeb2Ref.current = {
          slug:
            createdAgreement?.slug ?? web2.createdAgreement?.slug ?? undefined,
          id: createdAgreement?.id,
        };
      } else {
        completeTask('CREATE_WEB2_AGREEMENT');
      }

      const web2Slug = createdWeb2Ref.current.slug;
      const documentId = createdWeb2Ref.current.id;
      const web3SpaceId = arg.web3SpaceId;
      const existingChainId =
        linkedWeb3ProposalId ??
        persistedWeb3ProposalIdFrom(web3.createdAgreement?.proposalId);
      const chainAlreadySent =
        existingChainId != null || web3.createAgreementHash != null;
      let chainSubmitted = chainAlreadySent;
      const attempt = uploadAttemptRef.current;

      try {
        if (typeof documentId !== 'number') {
          throw new Error('The proposal was created without an id.');
        }
        if (!roleSavedRef.current) {
          startTask('CREATE_ROLE');
          await createCoreContributorRoleAction(
            {
              spaceId: arg.spaceId,
              documentId,
              recipient: arg.recipient,
              roleTitle: arg.roleTitle,
              durationValue: arg.durationValue,
              durationUnit: arg.durationUnit,
              timeCommitmentPercent: arg.timeCommitmentPercent,
              frequency:
                arg.frequency ??
                frequencyFromCompensationPeriod(arg.compensationPeriod),
              compensationPeriod: arg.compensationPeriod,
              payouts: arg.payouts,
              responsibilities: arg.responsibilities,
            },
            { authToken },
          );
          completeTask('CREATE_ROLE');
          roleSavedRef.current = true;
        } else {
          completeTask('CREATE_ROLE');
        }

        if (config && typeof web3SpaceId === 'number') {
          if (!chainAlreadySent) {
            startTask('CREATE_WEB3_AGREEMENT');
            await web3.createAgreement({
              spaceId: web3SpaceId,
            });
            completeTask('CREATE_WEB3_AGREEMENT');
            chainSubmitted = true;
          } else {
            completeTask('CREATE_WEB3_AGREEMENT');
          }
        }
        const files = schemaCreateAgreementFiles.parse(arg);
        lastFilesRef.current = files;
        if (agreementHasMediaToUpload(files)) {
          startTask('UPLOAD_FILES');
          await agreementFiles.upload(files, web2Slug);
          if (!isLiveUploadAttempt(attempt, uploadAttemptRef.current)) {
            return;
          }
          completeTask('UPLOAD_FILES');
        } else if (isLiveUploadAttempt(attempt, uploadAttemptRef.current)) {
          startTask('UPLOAD_FILES');
          completeTask('UPLOAD_FILES');
        }
      } catch (err) {
        if (!isLiveUploadAttempt(attempt, uploadAttemptRef.current)) {
          throw err;
        }
        if (chainSubmitted) {
          errorTask(
            'UPLOAD_FILES',
            err instanceof Error
              ? err.message
              : 'Failed to save proposal media',
          );
        } else {
          errorTask(
            'CREATE_ROLE',
            err instanceof Error ? err.message : 'Failed to save the role',
          );
        }
        if (web2Slug && !chainSubmitted) {
          await web2.deleteAgreementBySlug({ slug: web2Slug });
          createdWeb2Ref.current = {};
          roleSavedRef.current = false;
        }
        throw err;
      }
    },
  );

  React.useEffect(() => {
    const id = persistedWeb3ProposalIdFrom(web3.createdAgreement?.proposalId);
    if (id != null) setLinkedWeb3ProposalId(id);
  }, [web3.createdAgreement?.proposalId]);

  const web3ProposalIdToLink =
    linkedWeb3ProposalId ??
    persistedWeb3ProposalIdFrom(web3.createdAgreement?.proposalId);
  const web2SlugToLink =
    web2.createdAgreement?.slug ?? createdWeb2Ref.current.slug;
  const creationTxHash = web3.createAgreementHash;

  const { data: updatedWeb2Agreement, mutate: retryLink } = useSWR(
    web2SlugToLink && web3ProposalIdToLink != null && creationTxHash
      ? [
          web2SlugToLink,
          web3ProposalIdToLink,
          creationTxHash,
          'linkingWeb2AndWeb3',
        ]
      : null,
    async ([slug, web3ProposalId, hash]) => {
      try {
        startTask('LINK_WEB2_AND_WEB3_AGREEMENT');
        const result = await web2.updateAgreementBySlug({
          slug,
          web3ProposalId,
          creationTxHash: hash,
        });
        completeTask('LINK_WEB2_AND_WEB3_AGREEMENT');
        linkSucceededRef.current = true;
        return result;
      } catch (error) {
        linkSucceededRef.current = false;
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

  const errors = useMemo(
    () =>
      [
        web2.errorCreateAgreementMutation,
        web3.errorCreateAgreement,
        web3.errorWaitAgreementFromTransaction,
      ].filter(Boolean),
    [web2, web3],
  );

  const reset = useCallback(() => {
    const uploadTask = taskState.UPLOAD_FILES;
    const files = lastFilesRef.current;
    const slug =
      createdWeb2Ref.current.slug ?? web2.createdAgreement?.slug ?? undefined;
    const plan = planCoreContributorReset({
      waitError: web3.errorWaitAgreementFromTransaction,
      createAgreementHash: web3.createAgreementHash,
      linkedWeb3ProposalId,
      uploadFailed: uploadTask.status === TaskStatus.ERROR,
      uploadDone: uploadTask.status === TaskStatus.IS_DONE,
      hasFilesToRetry: Boolean(
        files && slug && agreementHasMediaToUpload(files),
      ),
    });
    setCurrentAction(undefined);
    resetTasks();
    if (plan.kind === 'abandon') {
      uploadAttemptRef.current += 1;
      web2.resetCreateAgreementMutation();
      web3.resetCreateAgreementMutation();
      createdWeb2Ref.current = {};
      roleSavedRef.current = false;
      linkSucceededRef.current = false;
      if (slug) {
        void web2.deleteAgreementBySlug({ slug }).catch(() => undefined);
      }
      return;
    }
    completeTask('CREATE_WEB2_AGREEMENT');
    completeTask('CREATE_ROLE');
    completeTask('CREATE_WEB3_AGREEMENT');
    if (plan.completeUpload) {
      completeTask('UPLOAD_FILES');
    } else if (plan.retryUpload && files && slug) {
      uploadAttemptRef.current += 1;
      const attempt = uploadAttemptRef.current;
      startTask('UPLOAD_FILES');
      void agreementFiles.upload(files, slug).then(
        () => {
          if (!isLiveUploadAttempt(attempt, uploadAttemptRef.current)) return;
          completeTask('UPLOAD_FILES');
        },
        (err) => {
          if (!isLiveUploadAttempt(attempt, uploadAttemptRef.current)) return;
          errorTask(
            'UPLOAD_FILES',
            err instanceof Error
              ? err.message
              : 'Failed to save proposal media',
          );
        },
      );
    }
    if (linkSucceededRef.current) {
      completeTask('LINK_WEB2_AND_WEB3_AGREEMENT');
    } else if (web3ProposalIdToLink != null) {
      void retryLink();
    }
    if (plan.retryWait) {
      void web3.retryWaitAgreementFromTransaction?.();
    }
  }, [
    agreementFiles,
    completeTask,
    errorTask,
    linkedWeb3ProposalId,
    resetTasks,
    retryLink,
    startTask,
    taskState.UPLOAD_FILES,
    web2,
    web3,
    web3ProposalIdToLink,
  ]);

  return {
    reset,
    createCoreContributor,
    agreement: {
      ...web2.createdAgreement,
      ...web3.createdAgreement,
      ...updatedWeb2Agreement,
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
