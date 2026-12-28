import {formatUnits} from 'viem';
import {NATIVE, type Network} from '@/core/chain';
import {assetCategory, type Asset, type AssetCategory} from '@/core/assets';
import {usdValue, type PriceMap} from '@/core/prices';
import {balanceOfSymbol, type VaultBalances} from './read';
import {earnedRaw, type Flows} from './flows';
import type {Position} from './positions';

/** Below this a position's earned is not shown, as on the Earn tab. */
const MIN_EARNED_USD = 1;

export type HoldingData = {
  symbol: string;
  icon?: string;
  address: string;
  free: number | null;
  yielding: number;
  lending: number;
  /** Each position behind the totals, with what it has earned, for the expanded row. */
  legs: {protocol: string; kind: 'staked' | 'supplied' | 'unstaking'; amount: number; earned: number}[];
  earned: number;
  total: number | null;
  usd: number | null;
  price: number | null;
  stable: boolean;
  category: AssetCategory;
  /** On the wrapped coin's row: how much of `free` is the chain's own coin, not wrapped. */
  coin?: number;
  change24h?: number | null;
  /** Owned on its network by a key that is not on this phone: counted, but not to be moved from here. */
  viewOnly?: boolean;
  /** The plain key that owns the smart wallet there, what `viewOnly` is worked out from; unset for a multisig's. */
  owner?: string;
  /** The network it is on, where the list holds several. */
  network?: Network;
  /** The entry of the wallet it is in, where the list holds several wallets'. */
  wallet?: number;
  /** The same asset on each network (and in each wallet) it is held on, where this row is all of them (core/all-networks). */
  parts?: HoldingData[];
};

/** An account's assets on one network, every catalogued one: free balance, positions, value. */
export function holdingRows(o: {
  network: Network;
  catalog: Asset[];
  balances: VaultBalances | null;
  positions: Position[];
  flows: Flows | null;
  prices: PriceMap;
  /** Waiting in a stake's withdrawal queue, in the wrapped coin it is paid back in. */
  queued: {amount: bigint; decimals: number; name: string} | null;
}): HoldingData[] {
  const {network, balances, positions, flows, prices} = o;
  // Stablecoins lead the list, then the rest in catalog order.
  const assets = [...o.catalog].sort((x, y) => Number(y.kind === 'stable') - Number(x.kind === 'stable'));
  return assets.map((a) => {
    const missing = !balances || balances.failedTokens.some((token) => token.address.toLowerCase() === a.address.toLowerCase());
    const free = missing ? null : Number(balanceOfSymbol(balances, a.symbol));
    const sum = (kind: Position['kind']) => positions.filter((p) => p.kind === kind && p.symbol === a.symbol).reduce((s, p) => s + Number(p.formatted), 0);
    const yielding = sum('staked');
    const lending = sum('supplied');
    /**
     * Earned on one position, by the Earn tab's rule: only on a position still worth more than a
     * dollar. A withdrawal leaves dust behind, and its lifetime earned beside it outweighed the
     * dust itself — the row then read as a negative principal plus earned. Unpriced shows nothing.
     */
    const earnedOn = (p: Position): number => {
      if (!flows) return 0;
      const amount = Number(p.formatted);
      const value = a.kind === 'stable' ? amount : usdValue(amount, a.symbol, prices);
      if (value == null || value <= MIN_EARNED_USD) return 0;
      const raw = earnedRaw(p, flows, network);
      const earned = raw != null ? Number(formatUnits(raw, p.decimals)) : 0;
      return earned < amount ? earned : 0;
    };
    const legs = positions
      .filter((p) => p.symbol === a.symbol && Number(p.formatted) > 0)
      .map((p): HoldingData['legs'][number] => ({
        protocol: p.protocolName,
        kind: p.kind as 'staked' | 'supplied',
        amount: Number(p.formatted),
        earned: earnedOn(p),
      }))
      // Yielding above lending, always, rather than whatever order the positions arrived in.
      .sort((x, y) => Number(x.kind === 'supplied') - Number(y.kind === 'supplied'));
    // The queue pays back in the wrapped coin (WETH, WTRX): count it there, as a leg of its own.
    const queued = o.queued && a.symbol === NATIVE[network].wrapped ? Number(formatUnits(o.queued.amount, o.queued.decimals)) : 0;
    if (queued > 0) legs.push({protocol: o.queued!.name, kind: 'unstaking', amount: queued, earned: 0});
    // Earnings accrued on this asset's yield/lend positions: what its legs show, summed.
    const earned = legs.reduce((s, l) => s + l.earned, 0);
    const total = free == null ? null : free + yielding + lending + queued;
    return {
      legs,
      symbol: a.symbol,
      icon: a.icon,
      address: a.address,
      free,
      yielding,
      lending,
      earned,
      total,
      usd: total == null ? null : usdValue(total, a.symbol, prices),
      price: usdValue(1, a.symbol, prices),
      stable: a.kind === 'stable',
      category: assetCategory(a.category),
      ...(balances && a.symbol === NATIVE[network].wrapped ? {coin: Number(formatUnits(balances.native.raw, NATIVE[network].decimals))} : {}),
    };
  });
}
