import {useCallback, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {NETWORKS, TESTNETS} from '@/core/network-store';
import {readSafeState} from './safe-owners';

export type SafeQuorum = {threshold: number; owners: number};
type CachedQuorum = {quorum: SafeQuorum; sourceNetwork: Network};

// Keep the last answer for each Safe on each network, so returning to the header does not blank it
// while a fresh read checks for owner or threshold changes.
const known = new Map<string, CachedQuorum>();

/**
 * A multisig's "n of m": how many owners must sign, of how many. Read on `network` first; a Safe not
 * deployed there (the vault reached it with the Safe-deploy activation, or not yet) is read on the
 * other networks of the same family. A Safe's owners and threshold can change on one network alone,
 * so an answer from a sibling is only a fallback when the Safe has no code here, not when its read
 * failed. Null for no Safe, or until (and unless) one of them answers.
 */
export function useSafeQuorum(safe: Address | undefined | null, network: Network): SafeQuorum | null {
  const testnet = TESTNETS.has(network);
  const key = safe ? `${network}:${safe.toLowerCase()}` : '';
  const [shown, setShown] = useState<{key: string; cached: CachedQuorum | null}>(() => ({
    key,
    cached: known.get(key) ?? null
  }));
  useFocusEffect(
    useCallback(() => {
      if (!safe) {
        setShown({key, cached: null});
        return;
      }
      setShown((previous) => {
        if (previous.key === key) return previous;
        return {key, cached: known.get(key) ?? null};
      });
      let live = true;
      const clearFallback = () => {
        if (!live) return;
        // A sibling answer is no longer reliable when this network may have its own Safe.
        if (known.get(key)?.sourceNetwork !== network) known.delete(key);
        setShown((previous) => {
          if (previous.key !== key || !previous.cached || previous.cached.sourceNetwork === network) return previous;
          return {key, cached: known.get(key) ?? null};
        });
      };
      const order = [network, ...NETWORKS.filter((n) => n !== network && TESTNETS.has(n) === testnet)].filter(
        (n) => !isTronNetwork(n)
      );
      (async () => {
        for (const n of order) {
          if (!live) return;
          try {
            const s = await readSafeState(n, safe);
            if (s.threshold > 0 && s.owners.length > 0) {
              const cached = {quorum: {threshold: s.threshold, owners: s.owners.length}, sourceNetwork: n};
              if (live) {
                known.set(key, cached);
                setShown({key, cached});
              }
              return;
            }
          } catch {
            // Check below whether the requested Safe is absent or its RPC read merely failed.
          }
          if (n === network) {
            try {
              const code = await publicClientFor(network).getCode({address: safe});
              // viem returns undefined when eth_getCode answers 0x for an undeployed Safe.
              if (code) {
                clearFallback();
                return;
              }
            } catch {
              clearFallback();
              return; // An uncertain read is not proof that the Safe is absent.
            }
          }
        }
      })();
      return () => {
        live = false;
      };
    }, [safe, network, key, testnet])
  );
  // A network or Safe switch must never show the previous selection's quorum for a frame.
  return shown.key === key ? (shown.cached?.quorum ?? null) : (known.get(key)?.quorum ?? null);
}
