import {useEffect, useState} from 'react';
import type {Address} from 'viem';
import {isTronNetwork, type Network} from '@/core/chain';
import {NETWORKS, TESTNETS} from '@/core/network-store';
import {readSafeState} from './safe-owners';

export type SafeQuorum = {threshold: number; owners: number};

// Read once per Safe and network family for the session; a change made in the app is seen on the
// next launch (or when Manage multisig reads it afresh).
const known = new Map<string, SafeQuorum>();

/**
 * A multisig's "n of m": how many owners must sign, of how many. Read on `network` first; a Safe not
 * deployed there (the vault reached it with the Safe-deploy activation, or not yet) is read on the
 * other networks of the same family, where its owners and threshold are the same. Null for no Safe,
 * or until (and unless) one of them answers.
 */
export function useSafeQuorum(safe: Address | undefined | null, network: Network): SafeQuorum | null {
  const testnet = TESTNETS.has(network);
  const key = safe ? `${testnet ? 'test' : 'main'}:${safe.toLowerCase()}` : '';
  const [quorum, setQuorum] = useState<SafeQuorum | null>(() => (key ? known.get(key) ?? null : null));
  useEffect(() => {
    if (!safe) {
      setQuorum(null);
      return;
    }
    const have = known.get(key);
    setQuorum(have ?? null);
    if (have) return;
    let live = true;
    const order = [network, ...NETWORKS.filter((n) => n !== network && TESTNETS.has(n) === testnet)].filter((n) => !isTronNetwork(n));
    (async () => {
      for (const n of order) {
        try {
          const s = await readSafeState(n, safe);
          if (s.threshold > 0 && s.owners.length > 0) {
            const q = {threshold: s.threshold, owners: s.owners.length};
            known.set(key, q);
            if (live) setQuorum(q);
            return;
          }
        } catch {
          // Not deployed on this network, or it did not answer: the next one.
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [safe, network, key, testnet]);
  return quorum;
}
