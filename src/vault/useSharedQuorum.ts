import {useCallback, useMemo, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {sharedQuorum, type QuorumAt, type SafeQuorum} from '@/core/quorum-rule';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {ownerVaultAddress} from './read';
import {readSafeState} from './safe-owners';
import {useOwnersSeen} from './watch-only';

// The last answer for each Safe on each network: coming back does not blank it while it is read again.
const known = new Map<string, SafeQuorum | 'absent'>();
const keyOf = (n: Network, safe: string) => `${n}:${safe.toLowerCase()}`;

/** What the Safe says there. Throws when that is not known. */
async function readQuorum(network: Network, safe: Address): Promise<SafeQuorum | 'absent'> {
  try {
    const s = await readSafeState(network, safe);
    if (s.threshold > 0 && s.owners.length > 0) return {threshold: s.threshold, owners: s.owners.length};
  } catch {
    // Not there, or not reached: told apart below.
  }
  if (await publicClientFor(network).getCode({address: safe})) throw new Error('safe-unread');
  return 'absent';
}

/**
 * For every network at once, each of `entries`' "n of m" by its index: only one that is the same multisig
 * rule on all of `networks`. A wallet can be a multisig's on one network and a plain key's on another.
 * `on` false: nothing is read. Who owns each is what the page's {useWatchOnly} of the same ones reads.
 */
export function useSharedQuorum(entries: VaultRef[], networks: Network[], on: boolean): Map<number, SafeQuorum> {
  const vaults = useVaults((s) => s.vaults);
  const nets = networks.filter((n) => !isTronNetwork(n));
  const asked = on ? entries.map((v) => ({v, at: walletKeyOf(v.index, vaults)})).filter((a) => a.at.startsWith('0x')) : [];
  const seen = useOwnersSeen();
  const [read, setRead] = useState(0);

  /** Whose it is there: a Safe's address, or why there is none. */
  const safeAt = (v: VaultRef, at: string, n: Network): Address | 'single' | 'unknown' => {
    const s = seen(n, at);
    if (!s) return 'unknown';
    if (s.owner) return s.contract ? (s.owner as Address) : 'single';
    // Not activated: its creator's, which the address says.
    return v.safe && ownerVaultAddress(v.safe, n)?.toLowerCase() === at.toLowerCase() ? v.safe : 'single';
  };
  const wallets = asked.map(({v, at}) => ({index: v.index, on: nets.map((n) => ({n, safe: safeAt(v, at, n)}))}));
  // One network that is no multisig settles it: the others are not read.
  const due = wallets.filter((w) => w.on.every((x) => x.safe.startsWith('0x'))).flatMap((w) => w.on.map((x) => keyOf(x.n, x.safe)));
  const sig = [...new Set(due)].join(',');
  useFocusEffect(
    useCallback(() => {
      let live = true;
      for (const key of sig ? sig.split(',') : []) {
        const [n, safe] = key.split(':') as [Network, Address];
        readQuorum(n, safe)
          .then((q) => known.set(key, q))
          .catch(() => {})
          .finally(() => live && setRead((x) => x + 1));
      }
      return () => {
        live = false;
      };
    }, [sig]),
  );
  const said = wallets.map((w) => `${w.index}=${w.on.map((x) => keyOf(x.n, x.safe)).join('+')}`).join(',');
  return useMemo(() => {
    const out = new Map<number, SafeQuorum>();
    for (const w of wallets) {
      const q = sharedQuorum(w.on.map((x): QuorumAt => (x.safe === 'single' || x.safe === 'unknown' ? x.safe : (known.get(keyOf(x.n, x.safe)) ?? 'unknown'))));
      if (q) out.set(w.index, q);
    }
    return out;
    // `said` is all of `wallets`; `read` counts what `known` has been told.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, read]);
}
