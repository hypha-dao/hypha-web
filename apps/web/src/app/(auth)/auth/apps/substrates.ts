/**
 * #2981: the connected-apps page shows one tab per substrate (channel) the person has apps on,
 * each with the apps connected there. No tabs while there is only one.
 */

/** What the grouping needs from an app entry. */
export type SubstrateEntry = {
  /** The person's consent record id (one app on one substrate). */
  id: string;
  /** Same for one app on every substrate it is on; never the client id (see `page.tsx`). */
  appKey: string;
  channelId: string;
  channelName: string;
};

export type SubstrateGroup<T extends SubstrateEntry> = {
  channelId: string;
  name: string;
  apps: T[];
};

/**
 * The substrates of the entries, in the order their first app appears (the list is newest first,
 * so the substrate with the latest connection comes first), each with its apps in list order.
 */
export function groupBySubstrate<T extends SubstrateEntry>(
  apps: readonly T[],
): SubstrateGroup<T>[] {
  const groups = new Map<string, SubstrateGroup<T>>();
  for (const app of apps) {
    const group = groups.get(app.channelId) ?? {
      channelId: app.channelId,
      name: app.channelName,
      apps: [],
    };
    group.apps.push(app);
    groups.set(app.channelId, group);
  }
  return [...groups.values()];
}

/** Whether the app of `entry` is also connected on another substrate (a disconnect there keeps it). */
export function onOtherSubstrates(
  apps: readonly SubstrateEntry[],
  entry: SubstrateEntry,
): boolean {
  return apps.some(
    (other) =>
      other.appKey === entry.appKey && other.channelId !== entry.channelId,
  );
}

/**
 * Opaque keys that are the same for one app across its entries: `a1`, `a2`, ... in order of first
 * appearance. Built on the server from the client ids, which never reach the page.
 */
export function appKeys(clientIds: readonly string[]): string[] {
  const keys = new Map<string, string>();
  return clientIds.map((clientId) => {
    let key = keys.get(clientId);
    if (!key) {
      key = `a${keys.size + 1}`;
      keys.set(clientId, key);
    }
    return key;
  });
}
