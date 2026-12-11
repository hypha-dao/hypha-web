'use client';

import useSWRMutation from 'swr/mutation';
import useSWR from 'swr';
import { useCallback, useMemo, useReducer, useState } from 'react';
import { z } from 'zod';
import { produce } from 'immer';

import { useIssueTokenMutationsWeb3Rpc } from './useIssueNewTokenMutations.web3.rsc';
import {
  useAgreementFileUploads,
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from './useAgreementFileUploads';
import { useTokenFileUploads } from './useTokenFileUploads';
import { useAgreementMutationsWeb2Rsc } from './useAgreementMutations.web2.rsc';
import {
  schemaCreateAgreementWeb2,
  schemaCreateAgreementFiles,
} from '../../validation';
import { useTokenMutationsWeb2Rsc } from './useTokenMutationWeb2.rsc';
import { Config } from '@wagmi/core';
import { updateTokenAction } from '../../server/actions';
import { ReferenceCurrency } from '../../types';
import { encodeOnChainTokenPrice } from '../../../common/web3/token-backing-vault';
import type { TokenType } from '../../../common';
import type { Space } from '../../../space/types';
import { splitWhitelistFormToTargets } from './whitelist-address-diff';
import { parseCapitalKey } from '../../../network/capitals';
import { requireOnChainProposal } from '../space-not-on-chain';

type TaskName =
  | 'CREATE_WEB2_AGREEMENT'
  | 'CREATE_WEB3_AGREEMENT'
  | 'UPLOAD_FILES'
  | 'UPLOAD_TOKEN_ICON'
  | 'CREATE_TOKEN'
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
  CREATE_WEB2_AGREEMENT: 'Creating Web2 Agreement...',
  CREATE_WEB3_AGREEMENT: 'Creating Web3 Agreement...',
  UPLOAD_FILES: 'Uploading files...',
  UPLOAD_TOKEN_ICON: 'Uploading token icon...',
  CREATE_TOKEN: 'Creating token...',
  LINK_WEB2_AND_WEB3_AGREEMENT: 'Linking Web2 and Web3 agreements...',
};

const initialTaskState: TaskState = {
  CREATE_WEB2_AGREEMENT: { status: TaskStatus.IDLE },
  CREATE_WEB3_AGREEMENT: { status: TaskStatus.IDLE },
  UPLOAD_FILES: { status: TaskStatus.IDLE },
  UPLOAD_TOKEN_ICON: { status: TaskStatus.IDLE },
  CREATE_TOKEN: { status: TaskStatus.IDLE },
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

type CreateIssueTokenArg = z.infer<typeof schemaCreateAgreementWeb2> & {
  agreementId?: number;
  spaceId: number;
  name: string;
  symbol: string;
  maxSupply: number;
  type: TokenType;
  iconUrl?: string | File;
  transferable: boolean;
  isVotingToken: boolean;
  decaySettings: {
    decayInterval: number;
    decayPercentage: number;
  };
  web3SpaceId: number;
  referencePrice?: number;
  referenceCurrency?: ReferenceCurrency;
  /** One form of capital. Empty when the token does not name one. */
  capital?: string | null;
  maxSupplyType?: { label: string; value: 'immutable' | 'updatable' };
  enableProposalAutoMinting?: boolean;
  enableAdvancedTransferControls?: boolean;
  transferWhitelist?: {
    to?: Array<{
      type: 'member' | 'space';
      address: string;
      includeSpaceMembers?: boolean;
    }>;
    from?: Array<{
      type: 'member' | 'space';
      address: string;
      includeSpaceMembers?: boolean;
    }>;
  };
  /** Mutual credit (RegularSpaceToken types only) */
  enableMutualCredit?: boolean;
  defaultCreditLimit?: number;
  creditWhitelistedSpaceIds?: number[];
  /** Wallet addresses granted minter rights on the new token (all token types). */
  authorizedMinters?: string[];
  /**
   * Resolves space rows in `transferWhitelist.from/to` → web3 space ids so the
   * factory `initialTransferWhitelistSpaceIds` / `initialReceiveWhitelistSpaceIds`
   * args are populated at deploy time.
   */
  spacesForWhitelistResolution?: Space[];
};

export const useCreateIssueTokenOrchestrator = ({
  authToken,
  config,
}: {
  authToken?: string | null;
  config?: Config;
}) => {
  const web2 = useAgreementMutationsWeb2Rsc(authToken);
  const web2TokenMutations = useTokenMutationsWeb2Rsc(authToken);
  const web3 = useIssueTokenMutationsWeb3Rpc({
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
  const tokenFiles = useTokenFileUploads(authToken);

  const [taskState, dispatch] = useReducer(
    progressStateReducer,
    initialTaskState,
  );
  const [currentAction, setCurrentAction] = useState<string>();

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

  const resetTasks = useCallback(() => {
    dispatch({ type: 'RESET' });
  }, []);

  const { trigger: createIssueToken } = useSWRMutation(
    'createIssueTokenOrchestration',
    async (_: string, { arg }: { arg: CreateIssueTokenArg }) => {
      requireOnChainProposal(config, arg.web3SpaceId);
      startTask('CREATE_WEB2_AGREEMENT');
      const inputWeb2 = schemaCreateAgreementWeb2.parse(arg);
      const createdAgreement = await web2.createAgreement(inputWeb2);
      completeTask('CREATE_WEB2_AGREEMENT');

      const web2Slug = createdAgreement?.slug;

      let iconUrl: string | undefined;
      if (arg.iconUrl instanceof File) {
        startTask('UPLOAD_TOKEN_ICON');
        const result = await tokenFiles.upload({ iconUrl: arg.iconUrl });
        iconUrl = result.iconUrl;
        console.log('iconUrl after upload:', iconUrl);
        completeTask('UPLOAD_TOKEN_ICON');
      } else {
        iconUrl = arg.iconUrl;
      }

      startTask('CREATE_TOKEN');
      const createdToken = await web2TokenMutations.createToken({
        ...arg,
        agreementId: createdAgreement.id,
        capital: parseCapitalKey(arg.capital),
        iconUrl,
        referencePrice: arg.referencePrice,
        referenceCurrency: arg.referenceCurrency,
      });
      completeTask('CREATE_TOKEN');

      let chainSubmitted = false;
      try {
        if (config) {
          startTask('CREATE_WEB3_AGREEMENT');

          const fixedMaxSupply =
            arg.maxSupplyType?.value === 'immutable' ? true : false;
          const autoMinting = arg.enableProposalAutoMinting ?? true;
          const { tokenPrice, priceCurrencyFeed } = encodeOnChainTokenPrice({
            referencePrice: arg.referencePrice,
            referenceCurrency: arg.referenceCurrency,
          });
          const useTransferWhitelist =
            arg.enableAdvancedTransferControls &&
            arg.transferWhitelist?.from &&
            arg.transferWhitelist.from.length > 0
              ? true
              : false;
          const useReceiveWhitelist =
            arg.enableAdvancedTransferControls &&
            arg.transferWhitelist?.to &&
            arg.transferWhitelist.to.length > 0
              ? true
              : false;

          /**
           * Form rows mix member addresses and space rows; the factory now takes
           * separate `address[]` (members) and `uint256[]` (space ids) lists, so
           * we split here using the spaces resolution table provided by the
           * plugin.
           */
          const spacesForResolution = arg.spacesForWhitelistResolution ?? [];
          const transferTargets = useTransferWhitelist
            ? splitWhitelistFormToTargets(
                arg.transferWhitelist?.from,
                spacesForResolution,
              )
            : { memberAddresses: [], spaceIds: [] };
          const receiveTargets = useReceiveWhitelist
            ? splitWhitelistFormToTargets(
                arg.transferWhitelist?.to,
                spacesForResolution,
              )
            : { memberAddresses: [], spaceIds: [] };

          const initialTransferWhitelist: `0x${string}`[] =
            transferTargets.memberAddresses;
          const initialReceiveWhitelist: `0x${string}`[] =
            receiveTargets.memberAddresses;
          const initialTransferWhitelistSpaceIds: number[] =
            transferTargets.spaceIds;
          const initialReceiveWhitelistSpaceIds: number[] =
            receiveTargets.spaceIds;

          /**
           * Guard against `splitWhitelistFormToTargets` silently dropping space
           * rows whose address can't be resolved to a `web3SpaceId` via
           * `spacesForResolution`. If the user picked space rows but none
           * resolved, deploying with `useTransferWhitelist`/`useReceiveWhitelist`
           * enabled and empty `initial(Transfer|Receive)WhitelistSpaceIds` would
           * brick transfers on the new token.
           */
          const countRequestedSpaceRows = (
            entries:
              | Array<{ type: 'member' | 'space'; address: string }>
              | undefined,
          ): number =>
            entries?.filter(
              (e) => e.type === 'space' && e.address?.startsWith('0x'),
            ).length ?? 0;
          const requestedTransferSpaceRows = countRequestedSpaceRows(
            arg.transferWhitelist?.from,
          );
          const requestedReceiveSpaceRows = countRequestedSpaceRows(
            arg.transferWhitelist?.to,
          );
          if (
            useTransferWhitelist &&
            initialTransferWhitelistSpaceIds.length < requestedTransferSpaceRows
          ) {
            throw new Error(
              `Cannot enable transfer whitelist: ${
                requestedTransferSpaceRows -
                initialTransferWhitelistSpaceIds.length
              } selected space(s) could not be resolved to a web3 space id. ` +
                `Refresh the spaces list and retry.`,
            );
          }
          if (
            useReceiveWhitelist &&
            initialReceiveWhitelistSpaceIds.length < requestedReceiveSpaceRows
          ) {
            throw new Error(
              `Cannot enable receive whitelist: ${
                requestedReceiveSpaceRows -
                initialReceiveWhitelistSpaceIds.length
              } selected space(s) could not be resolved to a web3 space id. ` +
                `Refresh the spaces list and retry.`,
            );
          }

          /**
           * Mutual credit only applies to RegularSpaceToken types — voice/ownership
           * factories don't accept these args. Toggle off for non-regular tokens.
           */
          const isRegularToken = (
            ['utility', 'credits', 'impact', 'community_currency'] as const
          ).includes(arg.type as never);
          const enableMutualCredit =
            (arg.enableMutualCredit ?? false) && isRegularToken;
          const defaultCreditLimit = enableMutualCredit
            ? arg.defaultCreditLimit ?? 0
            : 0;
          /**
           * Always include the issuing space so its members are eligible immediately.
           * `Set` dedupes when the user also explicitly picks the current space.
           * Guard against falsy/0 ids that would otherwise be silently encoded
           * into `batchAddCreditWhitelistSpaces` and reach the chain.
           */
          if (
            enableMutualCredit &&
            !(Number.isInteger(arg.web3SpaceId) && arg.web3SpaceId > 0)
          ) {
            throw new Error(
              `Cannot enable mutual credit: web3SpaceId must be a positive integer (got ${String(
                arg.web3SpaceId,
              )})`,
            );
          }
          const creditWhitelistSpaceIds = enableMutualCredit
            ? Array.from(
                new Set<number>([
                  ...(arg.creditWhitelistedSpaceIds ?? []),
                  arg.web3SpaceId,
                ]),
              )
            : [];

          const web3Result = await web3.createIssueToken({
            spaceId: arg.web3SpaceId,
            name: arg.name,
            symbol: arg.symbol,
            maxSupply: arg.maxSupply,
            transferable: arg.transferable,
            isVotingToken: arg.isVotingToken,
            type: arg.type,
            decayPercentage:
              arg.type === 'voice'
                ? arg.decaySettings.decayPercentage
                : undefined,
            decayInterval:
              arg.type === 'voice'
                ? arg.decaySettings.decayInterval
                : undefined,
            fixedMaxSupply,
            autoMinting,
            tokenPrice,
            priceCurrencyFeed,
            useTransferWhitelist,
            useReceiveWhitelist,
            initialTransferWhitelist,
            initialReceiveWhitelist,
            initialTransferWhitelistSpaceIds,
            initialReceiveWhitelistSpaceIds,
            defaultCreditLimit,
            initialCreditWhitelistSpaceIds: creditWhitelistSpaceIds,
            authorizedMinters: arg.authorizedMinters,
          });
          completeTask('CREATE_WEB3_AGREEMENT');
          chainSubmitted = true;
        }
        const files = schemaCreateAgreementFiles.parse(arg);
        if (agreementHasMediaToUpload(files)) {
          startTask('UPLOAD_FILES');
          await agreementFiles.upload(files, web2Slug);
          completeTask('UPLOAD_FILES');
        } else {
          startTask('UPLOAD_FILES');
          completeTask('UPLOAD_FILES');
        }
      } catch (err) {
        if (chainSubmitted) {
          errorTask(
            'UPLOAD_FILES',
            err instanceof Error
              ? err.message
              : 'Failed to save proposal media',
          );
        }
        if (web2Slug && !chainSubmitted) {
          await web2.deleteAgreementBySlug({ slug: web2Slug });
        }
        throw err;
      }
    },
  );

  const { data: updatedWeb2Agreement } = useSWR(
    web2.createdAgreement?.slug &&
      taskState.UPLOAD_FILES.status === TaskStatus.IS_DONE &&
      taskState.CREATE_WEB3_AGREEMENT.status === TaskStatus.IS_DONE &&
      web3.createdToken?.proposalId
      ? [
          web2.createdAgreement.slug,
          web3.createdToken.proposalId,
          'linkingWeb2AndWeb3',
        ]
      : null,
    async ([slug, web3ProposalId]) => {
      try {
        startTask('LINK_WEB2_AND_WEB3_AGREEMENT');
        const result = await web2.updateAgreementBySlug({
          slug,
          web3ProposalId: Number(web3ProposalId),
        });

        const updatedToken = await updateTokenAction(
          {
            agreementId: web2.createdAgreement!.id,
            agreementWeb3IdUpdate: Number(web3ProposalId),
          },
          { authToken: authToken! },
        );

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

  const errors = useMemo(
    () =>
      [
        web2.errorCreateAgreementMutation,
        web3.errorCreateToken,
        web3.errorWaitTokenFromTx,
      ].filter(Boolean),
    [web2, web3],
  );

  const reset = useCallback(() => {
    resetTasks();
    web2.resetCreateAgreementMutation();
    web3.resetCreateIssueToken();
  }, [resetTasks, web2, web3]);

  return {
    reset,
    createIssueToken,
    agreement: {
      ...web2.createdAgreement,
      ...web3.createdToken,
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
