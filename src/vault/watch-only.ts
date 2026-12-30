import {useEffect, useMemo} from 'react';
import {create} from 'zustand';
import {parseAbi, type Address} from 'viem';
import {walletMode} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {useAllNetworks} from '@/core/network-view';
import {getPref, setPref} from '@/core/prefs';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {onlyWatched, type Says} from '@/core/watch-rule';
import {listPhrases} from '@/wallet/keyring';
import {keyPathOf, useRotationStore} from '@/wallet/rotation-store';
import {deviceKeys} from './owned-vaults';

/**
 * Which wallets this phone can only look at: one added by its address alone (VaultRef `watch`), and one
 * whose owner, on the networks shown, is a key that is not here. Read from the chain, kept on the phone so
 * the mark does not come and go, and worked out against the keys here now, so importing one clears it.
 */

/** Whether an owner is one of this phone's: a key of it, or a multisig on its list. */
export function ownerOnPhone(address: string): boolean {
  const owner = address.toLowerCase();
  // A later key of a seed phrase still here: the record of its keys outlives a phrase that was deleted.
  const path = keyPathOf(owner);
  if (path && listPhrases().some((p) => p.id === (path.phrase ?? 'main'))) return true;
  const vaults = useVaults.getState().vaults.filter((v) => !v.watch);
  if (vaults.some((v) => v.owner?.toLowerCase() === owner || v.safe?.toLowerCase() === owner)) return true;
  return deviceKeys(vaults).some((k) => k.address.toLowerCase() === owner);
}

/** `owner` null: no smart wallet made there. `contract`: the owner is one, or it is no smart wallet of ours. */
type Seen = {at: number; owner: string | null; contract?: boolean};
const KEY = 'watch.owners';
const TTL_MS = 10 * 60_000;
const RETRY_MS = 15_000;
const KEEP = 200;
const OWNER_ABI = parseAbi(['function owner() view returns (address)']);

function load(): Record<string, Seen> {
  try {
    return JSON.parse(getPref(KEY) ?? '{}') as Record<string, Seen>;
  } catch {
    return {};
  }
}
const useOwners = create<{seen: Record<string, Seen>}>(() => ({seen: load()}));
const keyOf = (network: Network, address: string) => `${network}:${address.toLowerCase()}`;
const reading = new Set<string>();
const fresh = new Set<string>();

async function read(network: Network, address: Address): Promise<Seen> {
  const client = publicClientFor(network);
  const isCode = (code: string | undefined) => !!code && code !== '0x' && !code.startsWith('0xef0100');
  if (!isCode(await client.getCode({address}))) return {at: Date.now(), owner: null};
  const owner = await client.readContract({address, abi: OWNER_ABI, functionName: 'owner'});
  return {at: Date.now(), owner, contract: isCode(await client.getCode({address: owner}))};
}

/** Reads what is not known, or old. False when one did not answer. */
async function learn(network: Network, address: Address): Promise<boolean> {
  const key = keyOf(network, address);
  const have = useOwners.getState().seen[key];
  // Once each launch whatever was saved, then as it ages.
  if (reading.has(key) || (have && fresh.has(key) && Date.now() - have.at < TTL_MS)) return true;
  reading.add(key);
  try {
    const got = await read(network, address);
    fresh.add(key);
    const entries = Object.entries({...useOwners.getState().seen, [key]: got}).sort((a, b) => b[1].at - a[1].at);
    const seen = Object.fromEntries(entries.slice(0, KEEP));
    useOwners.setState({seen});
    setPref(KEY, JSON.stringify(seen));
    return true;
  } catch {
    return false;
  } finally {
    reading.delete(key);
  }
}

/** Who owns a wallet on a network, as {useWatchOnly} read it for the page; undefined until it has. */
export function useOwnersSeen(): (network: Network, address: string) => {owner: string | null; contract?: boolean} | undefined {
  const seen = useOwners((s) => s.seen);
  return (network, address) => seen[keyOf(network, address)];
}

/** Whether a wallet is known to be someone else's on a network: handed over there, to a key that is not here. */
export function useGivenAway(): (network: Network, address: string) => boolean {
  const seen = useOwners((s) => s.seen);
  return (network, address) => {
    const s = seen[keyOf(network, address)];
    return !!s?.owner && !s.contract && !ownerOnPhone(s.owner);
  };
}

function saysOf(network: Network, address: string, vaults: VaultRef[], seen: Record<string, Seen>): Says {
  const s = seen[keyOf(network, address)];
  if (!s) return 'unknown';
  if (s.owner) return ownerOnPhone(s.owner) ? 'mine' : s.contract ? 'unknown' : 'not';
  return vaults.some((v) => !v.watch && vaultAddressOf(v, network)?.toLowerCase() === address) ? 'free' : 'none';
}

/** The ones of `entries` this phone can only watch on all of `networks`, by index. */
export function useWatchOnly(entries: VaultRef[], networks: Network[]): Set<number> {
  const vaults = useVaults((s) => s.vaults);
  const laterKeys = useRotationStore((s) => s.keys);
  const seen = useOwners((s) => s.seen);
  const nets = networks.filter((n) => !isTronNetwork(n));
  // Its address is the same on every one of them; none is known before the first unlock.
  // One added by its address is always only watched, but whose it is is read too, for a multisig's "2/3".
  const asked = entries.map((v) => [v.index, walletKeyOf(v.index, vaults)] as const).filter(([, at]) => at.startsWith('0x'));
  const sig = `${nets.join(',')}|${asked.map((a) => a.join(':')).join(',')}`;
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async (left: number) => {
      const ok = await Promise.all(asked.flatMap(([, at]) => nets.map((n) => learn(n, at as Address))));
      if (live && left && ok.includes(false)) timer = setTimeout(() => void go(left - 1), RETRY_MS);
    };
    void go(3);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);
  const watched = entries.filter((v) => v.watch).map((v) => v.index).join(',');
  return useMemo(
    () =>
      new Set([
        ...(watched ? watched.split(',').map(Number) : []),
        ...asked.filter(([, at]) => onlyWatched(nets.map((n) => saysOf(n, at, vaults, seen)))).map(([index]) => index),
      ]),
    // What saysOf reads, and the entries by `sig`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig, watched, vaults, laterKeys, seen],
  );
}

/** Whether the entry `index` can only be watched on every network: its icon is the eye then. By what is known; the page reads it ({useWatchOnly}). */
export function useOnlyWatched(index: number | undefined): boolean {
  const every = useAllNetworks();
  const vaults = useVaults((s) => s.vaults);
  const laterKeys = useRotationStore((s) => s.keys);
  const seen = useOwners((s) => s.seen);
  const nets = every.join(',');
  return useMemo(() => {
    const v = index == null ? undefined : vaults.find((x) => x.index === index);
    if (!v) return false;
    if (v.watch) return true;
    const at = walletKeyOf(v.index, vaults);
    return at.startsWith('0x') && onlyWatched(every.filter((n) => !isTronNetwork(n)).map((n) => saysOf(n, at, vaults, seen)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, nets, vaults, laterKeys, seen]);
}

/** The smart wallet in front can only be watched on `network`: its pages show it, their buttons are off. */
export function useWatching(network: Network): boolean {
  return useWatchingOn(useMemo(() => [network], [network]), network);
}

/** Of `networks`, those where the smart wallet in front can only be watched, each on its own. */
export function useWatchedNetworks(networks: Network[]): Set<Network> {
  const front = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  const list = useMemo(() => (front ? [front] : []), [front]);
  useWatchOnly(list, networks); // reads the owners
  const vaults = useVaults((s) => s.vaults);
  const laterKeys = useRotationStore((s) => s.keys);
  const seen = useOwners((s) => s.seen);
  const sig = networks.join(',');
  return useMemo(() => {
    if (!front) return new Set<Network>();
    const at = walletKeyOf(front.index, vaults);
    return new Set(
      networks.filter((n) => !walletMode(n) && (front.watch || (!isTronNetwork(n) && at.startsWith('0x') && onlyWatched([saysOf(n, at, vaults, seen)])))),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [front, sig, vaults, laterKeys, seen]);
}

/** The same on all of `networks` together, `at` being the one in front: what the header's label says. */
export function useWatchingOn(networks: Network[], at: Network): boolean {
  const front = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  const list = useMemo(() => (front ? [front] : []), [front]);
  const watched = useWatchOnly(list, networks);
  return !!front && watched.has(front.index) && !walletMode(at);
}
