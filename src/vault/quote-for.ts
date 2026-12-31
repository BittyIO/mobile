/**
 * What an asset opens on Trade against: a stablecoin with some FREE to spend, for a pair that cannot be
 * paid for is a dead end. USDT first, then USDC; USDC when there is none. A stablecoin trades against
 * another one. Null where there is no second side.
 */
export function quoteFor(symbol: string, catalog: {symbol: string; kind: string}[], free: (symbol: string) => boolean): string | null {
  const options = catalog.filter((a) => a.kind === 'stable' && a.symbol !== symbol).map((a) => a.symbol);
  return (
    options.find((s) => s === 'USDT' && free(s)) ??
    options.find((s) => s === 'USDC' && free(s)) ??
    options.find(free) ??
    options.find((s) => s === 'USDC') ??
    options[0] ??
    null
  );
}

type Listed = {symbol: string; kind: string};

/**
 * The pair of what is held the most of, by value: the asset, and the stablecoin. Several accounts' `rows` are added up, earning
 * or not. Null for a side nothing is held of, or nothing the network's `catalog` has.
 */
export function heldPair(rows: {symbol: string; usd: number | null}[], catalog: Listed[]): {base: string | null; quote: string | null} {
  const worth = new Map<string, number>();
  for (const r of rows) worth.set(r.symbol, (worth.get(r.symbol) ?? 0) + (r.usd ?? 0));
  const most = (stable: boolean) =>
    catalog
      .filter((a) => (a.kind === 'stable') === stable && (worth.get(a.symbol) ?? 0) > 0)
      .sort((a, b) => worth.get(b.symbol)! - worth.get(a.symbol)!)[0]?.symbol ?? null;
  return {base: most(false), quote: most(true)};
}

type HeldAt = {wallet?: number; network?: string; symbol: string; usd: number | null; free?: number | null; viewOnly?: boolean};

/**
 * Who trades an asset, and where, of the networks it is `on`: on the one `chosen`, if it is there; whoever holds the most of
 * it on all of them together, where the most of that is, else has a stablecoin to buy it with, else the first of `wallets` on the network in `front`. Null where nothing trades it.
 */
export function tradePlace<P extends {network: string; asset: {symbol: string}}>(
  on: P[],
  {wallets, held, catalogOf, front, chosen = null}: {wallets: number[]; held: HeldAt[]; catalogOf: (part: P) => Listed[]; front: string; chosen?: string | null},
): {part: P; wallet: number; quote: string} | null {
  const places = wallets.flatMap((wallet) =>
    on.flatMap((part) => {
      const catalog = catalogOf(part);
      const its = held.filter((r) => r.wallet === wallet && r.network === part.network);
      const quote = quoteFor(part.asset.symbol, catalog, (s) => its.some((r) => r.symbol === s && (r.free ?? 0) > 0));
      if (!quote) return [];
      const worth = (is: (symbol: string) => boolean) => its.reduce((sum, r) => sum + (is(r.symbol) && !r.viewOnly ? (r.usd ?? 0) : 0), 0);
      return [{part, wallet, quote, has: worth((s) => s === part.asset.symbol), cash: worth((s) => catalog.some((a) => a.symbol === s && a.kind === 'stable'))}];
    }),
  );
  // On the network chosen, only what is held there counts.
  const inWallet = (p: (typeof places)[number]) =>
    places.reduce((sum, x) => sum + (x.wallet === p.wallet && (x.part.network === chosen) === (p.part.network === chosen) ? x.has : 0), 0);
  const best = places.map((p) => ({...p, all: inWallet(p)})).sort(
    (a, b) =>
      Number(b.part.network === chosen) - Number(a.part.network === chosen) ||
      b.all - a.all ||
      b.has - a.has ||
      b.cash - a.cash ||
      Number(b.part.network === front) - Number(a.part.network === front),
  )[0];
  return best ? {part: best.part, wallet: best.wallet, quote: best.quote} : null;
}
