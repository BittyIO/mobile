import {useCallback, useMemo, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {sharedQuorum, type QuorumAt, type SafeQuorum, type SharedQuorum} from '@/core/quorum-rule';
import {getPref, setPref} from '@/core/prefs';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {ownerVaultAddress} from './read';
import {readSafeState} from './safe-owners';
import {useOwnersSeen} from './watch-only';

type Answer = SafeQuorum | 'absent';
const KEPT = 'multisig.quorums';
const KEEP = 200;
const RETRY_MS = 5_000;
const TRIES = 4;

// The last answer for each Safe on each network, kept on the phone: neither coming back nor opening the app
// blanks it while it is read again, and one network that is slow to answer does not take it from all.
const known = new Map<string, Answer>(
  (() => {
    try {
      return Object.entries(JSON.parse(getPref(KEPT) ?? '{}') as Record<string, Answer>);
    } catch {
      return [];
    }
  })(),
);
function learned(key: string, q: Answer): void {
  // The newest last, the oldest let go.
  known.delete(key);
  known.set(key, q);
  setPref(KEPT, JSON.stringify(Object.fromEntries([...known].slice(-KEEP))));
}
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
 * For every network at once, each of `entries`' "n of m" by its index, on those of `networks` it is activated on;
 * `mixed` where a multisig owns it on all of them but by another rule. A wallet can be a multisig's on one network
 * and a plain key's on another: nothing then.
 * `on` false: nothing is read. Who owns each is what the page's {useWatchOnly} of the same ones reads.
 */
export function useSharedQuorum(entries: VaultRef[], networks: Network[], on: boolean): Map<number, SharedQuorum> {
  const vaults = useVaults((s) => s.vaults);
  const nets = networks.filter((n) => !isTronNetwork(n));
  const asked = on ? entries.map((v) => ({v, at: walletKeyOf(v.index, vaults)})).filter((a) => a.at.startsWith('0x')) : [];
  const seen = useOwnersSeen();
  const [read, setRead] = useState(0);

  /** Whose it is there: a Safe's address, or why there is none. */
  const safeAt = (v: VaultRef, at: string, n: Network): Address | 'single' | 'absent' | 'unknown' => {
    const s = seen(n, at);
    if (!s) return 'unknown';
    if (s.owner) return s.contract ? (s.owner as Address) : 'single';
    // Not activated: a multisig's own already where it is the one that creates it, which the address says. Else it is
    // nobody's to sign for there yet, and says nothing of the networks it is on.
    return v.safe && ownerVaultAddress(v.safe, n)?.toLowerCase() === at.toLowerCase() ? v.safe : 'absent';
  };
  const wallets = asked.map(({v, at}) => ({index: v.index, on: nets.map((n) => ({n, safe: safeAt(v, at, n)}))}));
  // One network that is no multisig settles it: the others are not read.
  const due = wallets.filter((w) => w.on.every((x) => x.safe === 'absent' || x.safe.startsWith('0x'))).flatMap((w) => w.on.filter((x) => x.safe !== 'absent').map((x) => keyOf(x.n, x.safe)));
  const sig = [...new Set(due)].join(',');
  useFocusEffect(
    useCallback(() => {
      let live = true;
      const timers: ReturnType<typeof setTimeout>[] = [];
      const ask = async (key: string, left: number): Promise<void> => {
        const [n, safe] = key.split(':') as [Network, Address];
        try {
          learned(key, await readQuorum(n, safe));
          if (live) setRead((x) => x + 1);
        } catch {
          // Not reached: again in a while. What was known stands.
          if (live && left > 1) timers.push(setTimeout(() => void ask(key, left - 1), RETRY_MS));
        }
      };
      for (const key of sig ? sig.split(',') : []) void ask(key, TRIES);
      return () => {
        live = false;
        timers.forEach(clearTimeout);
      };
    }, [sig]),
  );
  const said = wallets.map((w) => `${w.index}=${w.on.map((x) => keyOf(x.n, x.safe)).join('+')}`).join(',');
  return useMemo(() => {
    const out = new Map<number, SharedQuorum>();
    for (const w of wallets) {
      const q = sharedQuorum(w.on.map((x): QuorumAt => (x.safe === 'single' || x.safe === 'absent' || x.safe === 'unknown' ? x.safe : (known.get(keyOf(x.n, x.safe)) ?? 'unknown'))));
      if (q) out.set(w.index, q);
    }
    return out;
    // `said` is all of `wallets`; `read` counts what `known` has been told.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, read]);
}
