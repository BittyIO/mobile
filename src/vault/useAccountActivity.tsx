import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {Address} from 'viem';
import {isWalletAddress} from '@/core/account-mode';
import {newestFirst, timesOf} from '@/core/activity-feed';
import type {Network} from '@/core/chain';
import {NetworkHistory, type FeedRow, type History} from '@/screens/TransactionsScreen';
import {usePending} from '@/vault/pending';
import {useServedActivity} from '@/vault/served-activity';

export type ActivityWallet = {index: number; address: Address};
export type ActivityRow = FeedRow & {h: History};
const keyOf = (w: ActivityWallet, network: Network) => `${w.address.toLowerCase()}:${network}`;

/** The longest the list waits for every wallet and network before it shows those that have answered. */
const GATHER_MS = 3_000;

/** One wallet's history on each network, read as its Transactions page does; draws nothing. */
function WalletHistory({wallet, networks, reload, onHistory}: {wallet: ActivityWallet; networks: Network[]; reload: number; onHistory: (key: string, h: History) => void}) {
  const vault = !isWalletAddress(wallet.address);
  const {served} = useServedActivity(wallet.address, networks, vault, reload);
  const keep = useCallback((network: Network, h: History) => onHistory(keyOf(wallet, network), h), [onHistory, wallet.address]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {networks.map((n) => (
        <NetworkHistory key={n} network={n} address={wallet.address} kind={vault ? 'vault' : 'wallet'} served={served[n]} reload={reload} onHistory={keep} brief />
      ))}
    </>
  );
}

/**
 * What every wallet of the account did, together, the newest first: Home's Activity widget and the page behind it.
 * `readers` draws nothing, and has to be on the page: it is what reads.
 */
export function useAccountActivity(wallets: ActivityWallet[], networks: Network[], pulled: number) {
  // Read again on a pull, and when one of this phone's transactions settles.
  const settled = usePending((s) => s.txs.filter((x) => x.status === 'confirmed').map((x) => x.settledAt ?? 0).join(','));
  const [moved, setMoved] = useState(0);
  const was = useRef(settled);
  useEffect(() => {
    if (was.current === settled) return;
    was.current = settled;
    setMoved((n) => n + 1);
  }, [settled]);
  const reload = pulled + moved;

  const [of, setOf] = useState<Record<string, History>>({});
  const onHistory = useCallback((key: string, h: History) => setOf((s) => ({...s, [key]: h})), []);
  const sources = wallets.flatMap((wallet) => networks.map((network) => ({wallet, network, h: of[keyOf(wallet, network)]})));
  const scope = sources.map((s) => keyOf(s.wallet, s.network)).join(',');
  const [gathered, setGathered] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setGathered(scope), GATHER_MS);
    return () => clearTimeout(timer);
  }, [scope]);
  const waiting = sources.some(({h}) => !h || (h.loading && !h.ops.length));
  const ready = !waiting || (gathered === scope && sources.some(({h}) => h && (!h.loading || h.ops.length > 0)));

  const feed = useMemo(
    () =>
      ready
        ? newestFirst<ActivityRow>(
            sources.flatMap(({wallet, network, h}) => {
              if (!h) return [];
              const at = timesOf(h.ops);
              const key = keyOf(wallet, network);
              return [
                h.ops.map((op, i) => ({key: `${key}:${op.txHash}`, at: at[i], network, op, h})),
                h.failures.map((tx) => ({key: `${key}:relay-${tx.id}`, at: tx.at * 1000, network, tx, h})),
              ];
            }),
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `scope` stands for the wallets and networks
    [of, scope, ready],
  );
  return {
    feed,
    scope,
    /** Some wallet or network has not answered yet. */
    waiting,
    /** Any is being read, a pull too. */
    loading: sources.some(({h}) => !h || h.loading),
    /** The networks that could not be read. */
    failed: [...new Set(sources.filter(({h}) => h?.error && !h.loading && !h.ops.length).map((s) => s.network))],
    readers: wallets.map((w) => <WalletHistory key={w.address} wallet={w} networks={networks} reload={reload} onHistory={onHistory} />),
  };
}
