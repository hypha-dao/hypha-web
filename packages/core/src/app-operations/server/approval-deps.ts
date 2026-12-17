import 'server-only';

import { findChannelPersonId } from '../../data-access/people';
import { findClientRoute } from '../../control-plane/queries';
import {
  findServedChannel,
  resolveChannelAccess,
} from '../../control-plane/resolver';
import {
  findChannelMainSource,
  openChannelSource,
} from '../../control-plane/channel-source';
import { web3Client } from '../../common/server/web3-rpc/client';
import {
  APP_OPERATIONS_ACTOR,
  type ConfirmDeps,
} from '../../features/confirm-operation';
import type { ApprovalDeps } from '../../features/operation-approval';
import { privySignerProofCheck, privyWalletResolver } from './privy-ports';

/**
 * The approval page's and the confirm's real dependencies (#3010): the control plane for the
 * channel, the app's profile and grant; the channel's database for the person; Privy for the
 * wallet; the server's Base client for the chain. The source environment is named by the caller.
 */
export function createApprovalDeps({
  environment,
  apiEnabled,
}: {
  environment: string;
  /** The API's live switch, the one its requests check. */
  apiEnabled: ApprovalDeps['apiEnabled'];
}): ApprovalDeps {
  return {
    ...createConfirmDeps(),
    apiEnabled,
    findChannel: (slug) => findServedChannel({ slug, environment }),
    openChannel: (channelId) =>
      openChannelSource(channelId, {
        find: (id) => findChannelMainSource(id, environment),
      }),
    findClient: async (clientId) => {
      const route = await findClientRoute(clientId, { environment });
      if (!route) return null;
      return {
        displayName: route.profile.displayName,
        channelId: route.channel.id,
        status: route.profile.status,
        allowedOrigins: [...route.profile.allowedOrigins],
      };
    },
    channelAccess: (clientId, channelSlug) =>
      resolveChannelAccess({
        clientId,
        channelSlug,
        audienceChannels: [],
        environment,
      }),
    personIdOf: (channelId, sub) =>
      findChannelPersonId({ actor: APP_OPERATIONS_ACTOR, channelId }, { sub }),
    signerProof: privySignerProofCheck,
  };
}

/** What confirming needs: the person's wallet (Privy) and the chain (the server's Base client). */
export function createConfirmDeps(): ConfirmDeps {
  return { wallet: privyWalletResolver, chain: web3Client };
}
