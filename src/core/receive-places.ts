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

/** The one address of an account to copy: where Receive starts, on the network the app is on (`front`) if it is one of them that has its own, as Tron's. */
export function copyPlace<N extends string, E extends Entry>(entry: E, networks: N[], front: N, addressOf: (e: E, n: N) => string | null, givenAway: (n: N, address: string) => boolean): string | null {
  const places = receivePlaces(entry, networks, addressOf, givenAway);
  return (places.find((p) => front.startsWith('tron') && p.network === front) ?? places[0])?.address ?? null;
}
