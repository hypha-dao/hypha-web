'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  daoProposalsImplementationConfig,
  daoSpaceFactoryImplementationConfig,
} from '@hypha-platform/core/generated';
import { getGovernanceChainId } from './governance-chain-id';
import {
  OnProposalCreatedInput,
  publicClient,
  useCreateEvent,
  useSpacesByWeb3Ids,
} from '@hypha-platform/core/client';
import { useProposalActions } from './useProposalActions';
import { useTokenManagement } from './useTokenManagement';
import { useTokenDeploymentWatcher } from './useTokenDeploymentWatcher';
import { extractTokenAddressFromReceipt } from './extractTokenAddressFromReceipt';
import {
  applyTokenUpdateAction,
  deleteTokenUpdateAction,
} from '../../server/actions';

const chainId = getGovernanceChainId();

export const useProposalEvents = ({
  documentId,
  proposalId,
  tokenSymbol,
  authToken,
  enabled = true,
  onProposalExecuted,
  onProposalRejected,
  onProposalCreated,
}: {
  documentId?: number | null;
  proposalId?: number | null;
  tokenSymbol?: string | null;
  authToken?: string | null;
  /**
   * Whether the chain watchers run. Each one polls the RPC for as long as it
   * is mounted, so a caller that only needs them around an action (see
   * `useVote`) turns them off the rest of the time. Default: on.
   */
  enabled?: boolean;
  onProposalExecuted?: (transactionHash: string) => Promise<void>;
  onProposalRejected?: () => Promise<void>;
  onProposalCreated?: (params: OnProposalCreatedInput) => Promise<void>;
}) => {
  const {
    fetchTokens,
    deleteToken,
    updateToken,
    isDeletingToken,
    isUpdatingToken,
  } = useTokenManagement({ tokenSymbol, authToken });
  const { setupTokenDeployedWatcher } = useTokenDeploymentWatcher({
    proposalId: proposalId ?? 0,
    updateToken,
  });
  const { fetchProposalActions, isValidProposalAction } = useProposalActions();
  const { createEvent } = useCreateEvent({ authToken });
  const [joinState, setJoinState] = useState<{
    web3spaceIds: bigint[];
    memberAddress?: `0x${string}`;
  }>({ web3spaceIds: [] });
  const { spaces } = useSpacesByWeb3Ids(joinState.web3spaceIds, false);

  const handleProposalExecuted = useCallback(
    async (transactionHash: string) => {
      try {
        const actions = await fetchProposalActions(Number(proposalId));

        if (!isValidProposalAction(actions)) {
          await onProposalExecuted?.(transactionHash);
          // Apply token update if exists (for update token proposals)
          if (documentId && authToken) {
            try {
              await applyTokenUpdateAction(documentId, { authToken });
            } catch (error) {
              const msg =
                error instanceof Error ? error.message : String(error);
              if (
                /not found|no token update|does not exist/i.test(msg) === false
              ) {
                console.error('applyTokenUpdateAction failed:', error);
              }
            }
          }
          return;
        }

        setupTokenDeployedWatcher(transactionHash as `0x${string}`);

        try {
          const tokenAddress = await extractTokenAddressFromReceipt(
            transactionHash as `0x${string}`,
          );

          if (tokenAddress) {
            await updateToken({
              agreementWeb3Id: Number(proposalId),
              address: tokenAddress,
            });
          }
        } catch (receiptError) {
          console.log('Error extracting token address:', receiptError);
        }

        try {
          if (documentId && authToken) {
            await applyTokenUpdateAction(documentId, { authToken });
          }
        } catch (receiptError) {
          const msg =
            receiptError instanceof Error
              ? receiptError.message
              : String(receiptError);
          if (/not found|no token update|does not exist/i.test(msg) === false) {
            console.error('Error applying token update:', receiptError);
          }
        }

        await onProposalExecuted?.(transactionHash);
      } catch (error) {
        console.error('Error handling proposal execution:', error);
      }
    },
    [
      fetchProposalActions,
      isValidProposalAction,
      onProposalExecuted,
      extractTokenAddressFromReceipt,
      updateToken,
      proposalId,
      documentId,
      authToken,
      setupTokenDeployedWatcher,
    ],
  );

  const handleProposalRejected = useCallback(async () => {
    try {
      const actions = await fetchProposalActions(Number(proposalId));

      if (!isValidProposalAction(actions)) {
        await onProposalRejected?.();
        // Delete token update if exists (for update token proposals)
        if (documentId && authToken) {
          try {
            await deleteTokenUpdateAction(documentId, { authToken });
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            if (
              /not found|no token update|does not exist/i.test(msg) === false
            ) {
              console.error('deleteTokenUpdateAction failed:', error);
            }
          }
        }
        return;
      }

      const tokens = await fetchTokens();
      const token = tokens?.find((t) => t.symbol === tokenSymbol);

      if (token?.id != null) {
        await deleteToken({ id: BigInt(token.id) });
        await onProposalRejected?.();
      } else {
        console.error('Token not found for deletion');
        await onProposalRejected?.();
      }
    } catch (error) {
      console.error('Error handling proposal rejection:', error);
      await onProposalRejected?.();
    }
  }, [
    fetchProposalActions,
    isValidProposalAction,
    onProposalRejected,
    fetchTokens,
    deleteToken,
    proposalId,
    tokenSymbol,
    documentId,
    authToken,
  ]);

  const handleProposalCreated = useCallback(
    async ({
      creator,
      web3ProposalId,
      web3SpaceId,
    }: OnProposalCreatedInput) => {
      try {
        await onProposalCreated?.({
          creator,
          web3ProposalId,
          web3SpaceId,
        });
      } catch (error) {
        console.error('Error handling proposal creation:', error);
      }
    },
    [onProposalCreated],
  );

  // The watchers read the current ids and handlers through this ref, so a new
  // token, a loaded document or a re-created callback does not tear all five
  // down and start them again.
  const latest = useRef({
    documentId,
    proposalId,
    handleProposalExecuted,
    handleProposalRejected,
    handleProposalCreated,
    createEvent,
  });
  latest.current = {
    documentId,
    proposalId,
    handleProposalExecuted,
    handleProposalRejected,
    handleProposalCreated,
    createEvent,
  };

  const hasAuthToken = Boolean(authToken);
  // A watcher polls the RPC about once a second. Without a callback the
  // ProposalCreated one has nothing to call (the vote page passes none).
  const watchesProposalCreated = Boolean(onProposalCreated);

  useEffect(() => {
    if (!hasAuthToken || !enabled) {
      return;
    }

    const unwatchExecuted = publicClient.watchContractEvent({
      address: daoProposalsImplementationConfig.address[chainId],
      abi: daoProposalsImplementationConfig.abi,
      eventName: 'ProposalExecuted',
      onLogs: async (logs) => {
        for (const log of logs) {
          const {
            documentId,
            proposalId,
            handleProposalExecuted,
            createEvent,
          } = latest.current;
          if (!documentId || !proposalId) {
            return;
          }
          try {
            const eventProposalId = log.args.proposalId;
            if (eventProposalId === BigInt(proposalId)) {
              await handleProposalExecuted(log.transactionHash);
              await createEvent({
                type: 'executeProposal',
                referenceEntity: 'document',
                referenceId: documentId,
                parameters: {},
              });
            }
          } catch (error) {
            console.error('Error handling ProposalExecuted event:', error);
          }
        }
      },
      onError: (error) => {
        console.error('Error watching ProposalExecuted event:', error);
      },
    });

    const unwatchRejected = publicClient.watchContractEvent({
      address: daoProposalsImplementationConfig.address[chainId],
      abi: daoProposalsImplementationConfig.abi,
      eventName: 'ProposalRejected',
      onLogs: async (logs) => {
        for (const log of logs) {
          const {
            documentId,
            proposalId,
            handleProposalRejected,
            createEvent,
          } = latest.current;
          if (!documentId || !proposalId) {
            return;
          }
          try {
            const eventProposalId = log.args.proposalId;
            if (eventProposalId === BigInt(proposalId)) {
              await handleProposalRejected();
              await createEvent({
                type: 'rejectProposal',
                referenceEntity: 'document',
                referenceId: documentId,
                parameters: {},
              });
            }
          } catch (error) {
            console.error('Error handling ProposalRejected event:', error);
          }
        }
      },
      onError: (error) => {
        console.error('Error watching ProposalRejected event:', error);
      },
    });

    const unwatchExpired = publicClient.watchContractEvent({
      address: daoProposalsImplementationConfig.address[chainId],
      abi: daoProposalsImplementationConfig.abi,
      eventName: 'ProposalExpired',
      onLogs: async (logs) => {
        for (const log of logs) {
          const {
            documentId,
            proposalId,
            handleProposalRejected,
            createEvent,
          } = latest.current;
          if (!documentId || !proposalId) {
            return;
          }
          try {
            const eventProposalId = log.args.proposalId;
            if (eventProposalId === BigInt(proposalId)) {
              await handleProposalRejected();
              await createEvent({
                type: 'rejectProposal',
                referenceEntity: 'document',
                referenceId: documentId,
                parameters: {},
              });
            }
          } catch (error) {
            console.error('Error handling ProposalExpired event:', error);
          }
        }
      },
      onError: (error) => {
        console.error('Error watching ProposalExpired event:', error);
      },
    });

    const unwatchMemberJoined = publicClient.watchContractEvent({
      address: daoSpaceFactoryImplementationConfig.address[chainId],
      abi: daoSpaceFactoryImplementationConfig.abi,
      eventName: 'MemberJoined',
      onLogs: async (logs) => {
        for (const log of logs) {
          try {
            const web3SpaceId = log.args.spaceId;
            const memberAddress = log.args.memberAddress;
            if (web3SpaceId && memberAddress) {
              setJoinState({ web3spaceIds: [web3SpaceId], memberAddress });
            }
          } catch (error) {
            console.error('Error handling MemberJoined event:', error);
          }
        }
      },
      onError: (error) => {
        console.error('Error watching MemberJoined event:', error);
      },
    });

    const unwatchProposalCreated = !watchesProposalCreated
      ? () => undefined
      : publicClient.watchContractEvent({
          address: daoProposalsImplementationConfig.address[chainId],
          abi: daoProposalsImplementationConfig.abi,
          eventName: 'ProposalCreated',
          onLogs: async (logs) => {
            for (const log of logs) {
              try {
                const {
                  creator,
                  proposalId: web3ProposalId,
                  spaceId: web3SpaceId,
                } = log.args;
                if (creator && web3ProposalId && web3SpaceId) {
                  await latest.current.handleProposalCreated({
                    creator,
                    web3ProposalId,
                    web3SpaceId,
                  });
                }
              } catch (error) {
                console.error('Error handling ProposalCreated event:', error);
              }
            }
          },
          onError: (error) => {
            console.error('Error watching ProposalCreated event:', error);
          },
        });

    return () => {
      unwatchExecuted();
      unwatchRejected();
      unwatchExpired();
      unwatchMemberJoined();
      unwatchProposalCreated();
    };
  }, [hasAuthToken, enabled, watchesProposalCreated]);

  useEffect(() => {
    if (
      joinState.web3spaceIds.length > 0 &&
      joinState.memberAddress &&
      spaces?.length > 0
    ) {
      const createJoinSpaceEvent = async ({
        spaceId,
        memberAddress,
      }: {
        spaceId: number;
        memberAddress: string;
      }) => {
        await createEvent({
          type: 'joinSpace',
          referenceEntity: 'space',
          referenceId: spaceId,
          parameters: { memberAddress },
        });
        setJoinState({ web3spaceIds: [] });
      };
      const [space] = spaces;
      if (space?.id) {
        createJoinSpaceEvent({
          spaceId: space.id,
          memberAddress: joinState.memberAddress,
        });
      }
    }
  }, [joinState, spaces]);

  return {
    isDeletingToken,
    isUpdatingToken,
  };
};
