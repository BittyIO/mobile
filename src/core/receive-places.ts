type Entry = {vault?: string; network?: string; watch?: boolean};

/**
 * Where a smart wallet can be paid, of `networks`: where it has an address (`addressOf`), and is not known to be
 * someone else's (`givenAway`) — handed over on one network, it is still its owner's on the others. One only looked at
 * is offered everywhere it has an address. A received one is on its own network, listed or not.
 */
export function receivePlaces<N extends string, E extends Entry>(
  entry: E,
  networks: N[],
  addressOf: (e: E, n: N) => string | null,
  givenAway: (n: N, address: string) => boolean,
): {network: N; address: string}[] {
  const all = networks.flatMap((network) => {
    const address = addressOf(entry, network);
    return address ? [{network, address}] : [];
  });
  if (!all.length && entry.vault && entry.network) return [{network: entry.network as N, address: entry.vault}];
  const its = entry.watch ? all : all.filter((p) => !givenAway(p.network, p.address));
  return its.length ? its : all;
}
