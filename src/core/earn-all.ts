type Leg = {protocol: string; kind: 'staked' | 'supplied' | 'unstaking'; amount: number; earned: number};
type Holding = {symbol: string; free: number | null; price: number | null; stable: boolean; legs: Leg[]};
type Route = {protocol: string; name: string; kind: 'staking' | 'lending'; asset: {symbol: string; kind: string}};

export type EarnNetwork<N, R> = {
  network: N;
  routes: R[];
  /** What the account holds there; null while unknown. */
  held: Holding[] | null;
  /** The account has an address there. With none, nothing is held rather than unknown. */
  has: boolean;
  /** A route's yearly rate in percent; null while unknown. */
  apy: (route: R) => number | null;
};

export type EarnAllRow<N, R> = {
  network: N;
  route: R;
  /** In the position; null while unknown. */
  amount: number | null;
  earned: number;
  /** On its way out of a stake, in the queue or ready to claim. */
  queued: number;
  free: number | null;
  usd: number | null;
  apy: number | null;
};

const inUse = (r: {amount: number | null; queued: number}) => (r.amount ?? 0) > 0 || r.queued > 0;
const byMoney = (a: {usd: number | null}, b: {usd: number | null}) => (b.usd ?? 0) - (a.usd ?? 0);

/**
 * One Earn section over every network: a row for each network's own market, since each pays its own
 * rate. What the account has money in comes first, largest first, wherever it is; then the markets it
 * could use, dollars first and the best rate first. A market paying under `minApy` is only listed
 * where something is in it, as on one network's page.
 */
export function earnAllRows<N, R extends Route>(networks: EarnNetwork<N, R>[], minApy: number): EarnAllRow<N, R>[] {
  const rows = networks.flatMap(({network, routes, held, has, apy}) =>
    routes.map((route): EarnAllRow<N, R> => {
      const h = held?.find((x) => x.symbol === route.asset.symbol);
      const mine = (h?.legs ?? []).filter((l) => l.protocol.toLowerCase() === route.name.toLowerCase());
      const inIt = mine.filter((l) => l.kind === (route.kind === 'staking' ? 'staked' : 'supplied'));
      const queued = route.kind === 'staking' ? mine.filter((l) => l.kind === 'unstaking').reduce((s, l) => s + l.amount, 0) : 0;
      const amount = !h && has ? null : inIt.reduce((s, l) => s + l.amount, 0);
      const price = route.asset.kind === 'stable' ? 1 : (h?.price ?? null);
      return {
        network,
        route,
        amount,
        earned: inIt.reduce((s, l) => s + l.earned, 0),
        queued,
        free: h?.free ?? null,
        usd: amount == null || price == null ? null : (amount + queued) * price,
        apy: apy(route),
      };
    }),
  );
  const stable = (r: EarnAllRow<N, R>) => Number(r.route.asset.kind === 'stable');
  return rows
    .filter((r) => inUse(r) || r.apy == null || r.apy >= minApy)
    .sort((a, b) => Number(inUse(b)) - Number(inUse(a)) || (inUse(a) ? byMoney(a, b) : stable(b) - stable(a) || (b.apy ?? 0) - (a.apy ?? 0)));
}

export type EarnAsset<N, R> = {
  id: string;
  /** Each network's market, in the order of {earnAllRows}. */
  rows: EarnAllRow<N, R>[];
  /** Added up over the networks that are known; null while none is. */
  amount: number | null;
  earned: number;
  queued: number;
  free: number | null;
  usd: number | null;
};

/**
 * Those rows by asset: the same coin in the same protocol is one, `idOf` saying which coin it is.
 * What holds the most comes first; those with nothing in them keep the order of their best market.
 */
export function earnAssets<N, R extends Route>(rows: EarnAllRow<N, R>[], idOf: (symbol: string) => string): EarnAsset<N, R>[] {
  const by = new Map<string, EarnAllRow<N, R>[]>();
  for (const r of rows) {
    const id = `${idOf(r.route.asset.symbol)}:${r.route.name.toLowerCase()}`;
    by.set(id, [...(by.get(id) ?? []), r]);
  }
  const add = (list: EarnAllRow<N, R>[], k: 'amount' | 'free' | 'usd') => {
    const known = list.map((r) => r[k]).filter((v): v is number => v != null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  };
  return [...by.entries()]
    .map(([id, list]) => ({
      id,
      rows: list,
      amount: add(list, 'amount'),
      earned: list.reduce((s, r) => s + r.earned, 0),
      queued: list.reduce((s, r) => s + r.queued, 0),
      free: add(list, 'free'),
      usd: add(list, 'usd'),
    }))
    .sort((a, b) => Number(inUse(b)) - Number(inUse(a)) || (inUse(a) ? byMoney(a, b) : 0));
}
