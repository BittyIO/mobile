/**
 * One asset's position and P&L, computed on the SERVER from the vault's swap history — see
 * `/api/ethereum/vaults/position/[vault]`. The accounting (average cost, realized/unrealized,
 * today's 24h move) lives there so every client reads the same figures; this is just the fetch.
 */
import {apiFetch, apiUrl, type Network} from '@/core/chain';

export type Position = {
  symbol: string;
  /** Live on-chain balance of the asset, in human units. */
  amount: number;
  /** Current USD spot, or null when unpriceable. */
  price: number | null;
  marketValue: number | null;
  /** Trade-derived average cost per unit, null when nothing was ever bought. */
  avgPrice: number | null;
  costBasis: number | null;
  unrealizedPnl: number | null;
  realizedPnl: number;
  /** Total-return percentage: (unrealized + realized) / cost basis. */
  pnlPct: number | null;
  /** 24h value move on the held amount. */
  todayPnl: number | null;
  change24h: number | null;
};

/** The position for `symbol` in `vault`, or null if the server could not price it. Best-effort. */
export async function fetchPosition(
  vault: string,
  network: Network,
  symbol: string,
): Promise<Position | null> {
  try {
    const url = `${apiUrl(`/api/ethereum/vaults/position/${vault}`, network)}&symbol=${encodeURIComponent(symbol)}`;
    const res = await apiFetch(url);
    if (!res.ok) return null;
    const j = (await res.json()) as Partial<Position> & {error?: string};
    if (j.error || typeof j.amount !== 'number') return null;
    return j as Position;
  } catch {
    return null;
  }
}

/**
 * The positions for every symbol in `symbols`, in one request (`?symbols=`), for the Overview's
 * Positions list. The server leaves out stablecoins and anything it cannot price, so the answer may
 * be shorter than the ask. Null when the request itself fails, as against an empty list.
 */
export async function fetchPositions(vault: string, network: Network, symbols: string[]): Promise<Position[] | null> {
  if (symbols.length === 0) return [];
  try {
    const url = `${apiUrl(`/api/ethereum/vaults/position/${vault}`, network)}&symbols=${symbols.map(encodeURIComponent).join(',')}`;
    const res = await apiFetch(url);
    // A server without the `symbols` form (400) is asked one asset at a time, as before it.
    if (res.status === 400) {
      const each = await Promise.all(symbols.map((s) => fetchPosition(vault, network, s)));
      return each.filter((p): p is Position => p != null && p.amount > 0);
    }
    if (!res.ok) return null;
    const j = (await res.json()) as {positions?: Position[]; error?: string};
    if (j.error || !Array.isArray(j.positions)) return null;
    return j.positions.filter((p) => typeof p.amount === 'number');
  } catch {
    return null;
  }
}

const sumOrNull = (xs: (number | null)[]): number | null => {
  const known = xs.filter((x): x is number => x != null);
  return known.length ? known.reduce((s, x) => s + x, 0) : null;
};

/**
 * One position per asset across several networks — All networks on the Positions page.
 *
 * Amounts, values, cost and P&L add up; the average cost is the cost over the amount it covers, and
 * the return is recomputed from the sums, as the server computes it for one network: (unrealized +
 * realized) / cost basis, in percent. The 24h change is the asset's own price move, so the
 * value-weighted mean of what each network reported.
 */
export function mergePositions(lists: Position[][]): Position[] {
  const by = new Map<string, Position[]>();
  for (const list of lists) for (const p of list) by.set(p.symbol, [...(by.get(p.symbol) ?? []), p]);
  return [...by.values()].map((ps) => {
    if (ps.length === 1) return ps[0];
    const amount = ps.reduce((s, p) => s + p.amount, 0);
    const marketValue = sumOrNull(ps.map((p) => p.marketValue));
    const costBasis = sumOrNull(ps.map((p) => p.costBasis));
    const costed = ps.filter((p) => p.costBasis != null).reduce((s, p) => s + p.amount, 0);
    const unrealizedPnl = sumOrNull(ps.map((p) => p.unrealizedPnl));
    const realizedPnl = ps.reduce((s, p) => s + p.realizedPnl, 0);
    const weighted = ps.filter((p) => p.change24h != null && p.marketValue != null);
    const weight = weighted.reduce((s, p) => s + (p.marketValue as number), 0);
    return {
      symbol: ps[0].symbol,
      amount,
      price: ps.find((p) => p.price != null)?.price ?? null,
      marketValue,
      avgPrice: costBasis != null && costed > 0 ? costBasis / costed : null,
      costBasis,
      unrealizedPnl,
      realizedPnl,
      pnlPct: costBasis ? (((unrealizedPnl ?? 0) + realizedPnl) / costBasis) * 100 : null,
      todayPnl: sumOrNull(ps.map((p) => p.todayPnl)),
      change24h: weight > 0 ? weighted.reduce((s, p) => s + (p.change24h as number) * (p.marketValue as number), 0) / weight : ps[0].change24h,
    };
  });
}
