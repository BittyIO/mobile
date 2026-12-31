import {useCallback, useEffect, useMemo, useState} from 'react';
import {AppState} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import {create} from 'zustand';
import {useShallow} from 'zustand/react/shallow';
import {formatUnits, type Address} from 'viem';
import {accountOn, isWalletAddress, readAddressOn, useAccountModes, useDefaultAccount, useGeneralWallet, useHiddenWallets} from '@/core/account-mode';
import {joinNetworks, markViewOnly} from '@/core/all-networks';
import {currentCatalog, fetchCatalog, hasCatalog} from '@/core/asset-catalog';
import {ASSETS} from '@/core/assets';
import {API_BASE, apiFetch, NATIVE, publicClientFor, type Network} from '@/core/chain';
import {servedAged, servedAmounts, type ServedNetwork} from '@/core/served-holdings';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks} from '@/core/network-view';
import {getPref, setPref} from '@/core/prefs';
import {fetchPrices, type PriceMap} from '@/core/prices';
import {useVaults} from '@/core/vault-store';
import {useRotationStore} from '@/wallet/rotation-store';
import {fetchFlows, flowMap, withPendingFlows, type Flows} from './flows';
import {holdingRows, type HoldingData} from './holding-rows';
import {getLidoUnstake, queuedStakeAdapter, queueUnits} from './lido';
import {vaultOwnerOf} from './owned-vaults';
import {usePending} from './pending';
import {fetchHeldStethPosition, fetchSkyPosition, looseStethPosition, positionsFrom, type Position} from './positions';
import {readVaultBalances, type VaultBalances} from './read';
import {fetchMarketStats} from './useMarketStats';
import {readPositions} from './useVaultPositions';
import {ownerOnPhone} from './watch-only';

/**
 * What the account in front holds on every network, for the Overview's "All networks".
 *
 * Each network is read, kept and shown on its own: a slow or unreachable one delays and fails alone,
 * and its last complete figures stand in meanwhile, named as not current ({joinNetworks}'s `missing`).
 * The same sources, sum and saved copy as the Overview of that one network, so the two agree.
 */
/** `at`: when it was last asked for; `from`: when the figures on hand were read. */
type Slot = {rows: HoldingData[] | null; stale: boolean; loading: boolean; at: number; from: number};
const useSlots = create<{byKey: Record<string, Slot>}>(() => ({byKey: {}}));
const keyOf = (network: Network, address: string) => `${network}:${address.toLowerCase()}`;
/** The Overview of one network keeps its rows under the same name. */
const snapKey = (key: string) => `overview.snapshot.${key}`;

const STALE_MS = 30_000;
const REFRESH_MS = 3 * 60_000;
/** The longest the first total waits for a slow network before it is shown without it. */
const WAIT_MS = 14_000;
const STATS_WAIT_MS = 2_500;
/** A network the server is slow on is read by the phone after this. */
const SERVER_WAIT_MS = 10_000;
const SERVER_OFF_MS = 60_000;
const AGAIN_MS = 5_000;
/** A seed phrase's wallets are asked for a few at a time. */
const WALLETS_AT_ONCE = 4;

function savedRows(key: string): HoldingData[] | null {
  try {
    const raw = getPref(snapKey(key));
    return raw ? (JSON.parse(raw) as HoldingData[]) : null;
  } catch {
    return null;
  }
}

/** The plain key that owns a smart wallet there: without it on this phone, this phone can only look at it. */
async function plainOwner(network: Network, address: Address): Promise<string | null> {
  const owner = await vaultOwnerOf(network, address);
  if (!owner) return null;
  // A contract may be a multisig one of these keys signs for: counted, as the network's own page does.
  const code = await publicClientFor(network).getCode({address: owner});
  return !code || code === '0x' || code.startsWith('0xef0100') ? owner : null;
}

type Read = {rows: HoldingData[]; whole: boolean};
type Parts = {
  /** The plain key that owns it, if one does. */
  owner: string | null;
  balances: VaultBalances;
  positions: Position[];
  /** In the withdrawal queue, raw. */
  queued: bigint;
  flows: Flows | null;
  prices: PriceMap;
  whole: boolean;
};

/** Read by the phone itself: straight after one of its own transactions, and where the server has no answer. */
async function read(network: Network, address: Address, isVault: boolean, fresh: boolean): Promise<Read> {
  // Which tokens there are to read: without the list, one the build does not know would go missing.
  // A saved list is read against at once; a newer one counts from the next read.
  const catalogIn = fetchCatalog(network).catch(() => null);
  if (!hasCatalog(network)) await catalogIn;
  const catalog = currentCatalog(network);
  const queue = queuedStakeAdapter(network);
  const from = Date.now();
  let whole = true;
  const failed = <T,>(v: T) => () => {
    whole = false;
    return v;
  };
  const [owner, balances, served, sky, steth, unstake, flows, prices] = await Promise.all([
    isVault ? plainOwner(network, address).catch(() => null) : null,
    readVaultBalances(address, network),
    readPositions(address, network, fresh)
      .catch(() => (fresh ? readPositions(address, network, false) : Promise.reject(new Error('positions'))))
      .catch(failed([])),
    // The live read stands in for the server's row; one that failed leaves the server's alone.
    fetchSkyPosition(address, network).catch(() => undefined),
    fetchHeldStethPosition(address, network).catch(() => undefined),
    queue ? getLidoUnstake(address, queue.protocol, network).catch(failed(null)) : null,
    // With what this phone has sent and the server does not hold yet, or a new deposit reads as earned.
    fetchFlows(address, network).then((f) => withPendingFlows(f, address, network, from)).catch(() => null),
    fetchPrices(catalog.map((a) => a.symbol), network),
  ]);
  if (balances.failedTokens.length) whole = false;
  const withSky = sky === undefined ? served : [...served.filter((p) => !(p.kind === 'staked' && p.protocolName === 'Sky')), ...(sky ? [sky] : [])];
  const positions = steth && !withSky.some((p) => p.kind === 'staked' && p.protocolName === 'Lido') ? [...withSky, steth] : withSky;
  const built = rowsOf(network, {owner, balances, positions, queued: unstake ? unstake.unstaking + unstake.claimable : BigInt(0), flows, prices, whole});
  const owned = built.rows.filter((r) => (r.total ?? 0) > 0);
  // The day's move is a nicety: the total does not wait long for it.
  const stats = owned.length
    ? await Promise.race([
        fetchMarketStats(network, owned.map((r) => r.symbol).sort().join(',')).catch(() => null),
        new Promise<null>((done) => setTimeout(() => done(null), STATS_WAIT_MS)),
      ])
    : null;
  return stats ? {...built, rows: built.rows.map((r) => ({...r, change24h: stats.get(r.symbol)?.change24h}))} : built;
}

function rowsOf(network: Network, o: Parts): Read {
  const catalog = currentCatalog(network);
  const queue = queuedStakeAdapter(network);
  const read = holdingRows({
    network,
    catalog,
    balances: o.balances,
    positions: o.positions,
    flows: o.flows,
    prices: o.prices,
    queued: queue && o.queued > BigInt(0) ? {amount: o.queued, decimals: queueUnits(network), name: queue.name} : null,
  });
  const {owner} = o;
  const rows = owner ? read.map((r) => ({...r, owner})) : read;
  // The price service not answering at all is a failed read; one token it has no price for is not.
  const stable = new Set(catalog.filter((a) => a.kind === 'stable').map((a) => a.symbol));
  const priced = [...o.prices.keys()].some((sym) => !stable.has(sym));
  return {rows, whole: o.whole && (priced || !rows.some((r) => (r.total ?? 0) > 0 && !r.stable))};
}

/**
 * The server's answer for one network as the same rows, or null when it is not a whole one: the phone
 * then reads that network itself. `before`: the rows on hand, for a price the server did not send.
 */
async function fromServer(s: ServedNetwork, network: Network, address: Address, isVault: boolean, before: HoldingData[] | null): Promise<Read | null> {
  const seen = new Set<string>();
  const tokens = [...currentCatalog(network), ...ASSETS[network]].filter((a) => {
    const k = a.address.toLowerCase();
    return seen.has(k) ? false : !!seen.add(k);
  });
  const amounts = servedAmounts(s, tokens.map((a) => a.address));
  if (!amounts) return null;
  const native = BigInt(s.native);
  const {symbol, wrapped, decimals} = NATIVE[network];
  const balances: VaultBalances = {
    vault: address,
    native: {symbol, address: 'native', decimals, kind: 'native', raw: native, formatted: formatUnits(native, decimals)},
    tokens: tokens.map((a, i) => {
      const raw = a.symbol === wrapped ? amounts[i] + native : amounts[i];
      return {symbol: a.symbol, address: a.address, decimals: a.decimals, kind: a.kind, raw, formatted: formatUnits(raw, a.decimals)};
    }),
    failedTokens: [],
  };
  const prices: PriceMap = new Map((before ?? []).flatMap((r) => (r.price != null ? [[r.symbol, r.price] as const] : [])));
  for (const [sym, usd] of Object.entries(s.prices)) prices.set(sym, usd);
  let positions: Position[] = [];
  let queued = BigInt(0);
  let flows: Flows | null = null;
  if (!isVault) {
    // A general wallet's own Earn positions: the server indexes smart wallets only.
    const queue = queuedStakeAdapter(network);
    const [own, unstake] = await Promise.all([
      readPositions(address, network, false),
      queue ? getLidoUnstake(address, queue.protocol, network) : null,
    ]);
    positions = own;
    queued = unstake ? unstake.unstaking + unstake.claimable : queued;
  } else if (s.vault) {
    positions = positionsFrom(s.vault.positions, network);
    const loose = looseStethPosition(BigInt(s.vault.looseSteth), network);
    if (loose && !positions.some((p) => p.kind === 'staked' && p.protocolName === 'Lido')) positions.push(loose);
    queued = BigInt(s.vault.queued);
    flows = s.vault.flows && withPendingFlows({stake: flowMap(s.vault.flows.stake), supply: flowMap(s.vault.flows.supply)}, address, network, s.at);
  }
  const owner = isVault && s.vault && !s.vault.ownerIsContract ? s.vault.owner : null;
  const built = rowsOf(network, {owner, balances, positions, queued, flows, prices, whole: true});
  if (!built.whole) return null;
  return {...built, rows: built.rows.map((r) => ({...r, change24h: s.stats[r.symbol]?.change24h}))};
}

const seq = new Map<string, number>();
/** `wallet`: its entry, where several wallets are read together. */
type Account = {network: Network; address: Address; isVault: boolean; wallet?: number};
/** The settled transactions each slot was last read for: the Overview and Earn both watch for them. */
const readFor = new Map<string, string>();

/** Starts a read of one network; what it gives writes to the slot, unless a later one has started. */
function begin(network: Network, address: Address) {
  const key = keyOf(network, address);
  const mine = (seq.get(key) ?? 0) + 1;
  seq.set(key, mine);
  const current = () => seq.get(key) === mine;
  const patch = (next: Partial<Slot>) => {
    if (!current()) return;
    useSlots.setState((s) => ({byKey: {...s.byKey, [key]: {...(s.byKey[key] ?? {rows: savedRows(key), stale: true, loading: false, at: 0, from: 0}), ...next}}}));
  };
  patch({loading: true});
  return {
    current,
    slot: () => useSlots.getState().byKey[key],
    /** `from`: when the figures were read. */
    keep: ({rows, whole}: Read, from: number) => {
      if (!current()) return;
      if (whole) {
        patch({rows, stale: false, from});
        setPref(snapKey(key), JSON.stringify(rows));
      } else {
        // Part of it only: the last complete figures if there are any, never a lower sum in their place.
        patch({rows: useSlots.getState().byKey[key]?.rows ?? savedRows(key) ?? rows, stale: true});
      }
    },
    fail: () => patch({stale: true}),
    end: () => patch({loading: false, at: Date.now()}),
  };
}

/** One network, read by the phone. */
async function load({network, address, isVault}: Account, fresh = false): Promise<void> {
  const run = begin(network, address);
  const from = Date.now();
  try {
    run.keep(await read(network, address, isVault, fresh), from);
  } catch {
    run.fail();
  } finally {
    run.end();
  }
}

/** The server without this endpoint, or not answering: left alone until then. */
let serverOffUntil = 0;
async function askServer(address: Address, networks: Network[], fresh: boolean): Promise<ServedNetwork[]> {
  if (Date.now() < serverOffUntil) return [];
  try {
    const res = await apiFetch(`${API_BASE}/api/holdings?address=${address}&networks=${networks.join(',')}${fresh ? '&fresh=1' : ''}`, undefined, SERVER_WAIT_MS);
    if (!res.ok) throw new Error(`holdings ${res.status}`);
    return ((await res.json()) as {networks?: ServedNetwork[]}).networks ?? [];
  } catch {
    serverOffUntil = Date.now() + SERVER_OFF_MS;
    return [];
  }
}

/**
 * Several networks in one request to the server, which holds the answer for the next one. A network it
 * does not answer for, whole, is read by the phone as before.
 */
async function loadMany(accounts: Account[], fresh = false, again = true): Promise<void> {
  const groups = new Map<string, Account[]>();
  for (const a of accounts) groups.set(a.address.toLowerCase(), [...(groups.get(a.address.toLowerCase()) ?? []), a]);
  const queue = [...groups.values()];
  const next = async (): Promise<void> => {
    const group = queue.shift();
    if (!group) return;
    await loadWallet(group, fresh, again).catch(() => {});
    return next();
  };
  await Promise.all(Array.from({length: WALLETS_AT_ONCE}, next));
}

async function loadWallet(group: Account[], fresh: boolean, again: boolean): Promise<void> {
  const runs = group.map((a) => ({a, run: begin(a.network, a.address)}));
  // Which tokens the phone lists: without the server's own list, one the build does not know would be missing.
  const lists = Promise.all(group.map((a) => (hasCatalog(a.network) ? void fetchCatalog(a.network) : fetchCatalog(a.network).catch(() => null))));
  const [served] = await Promise.all([askServer(group[0].address, group.map((a) => a.network), fresh), lists]);
  const aged: Account[] = [];
  await Promise.all(
    runs.map(async ({a, run}) => {
      if (!run.current()) return;
      const s = served.find((x) => x.network === a.network);
      // Older than what the phone read itself, after a transaction of its own: that one stands.
      if (s && s.at < (run.slot()?.from ?? 0)) {
        aged.push(a);
        return run.end();
      }
      const got = s ? await fromServer(s, a.network, a.address, a.isVault, run.slot()?.rows ?? null).catch(() => null) : null;
      if (!run.current()) return;
      if (!s || !got) return load(a);
      run.keep(got, s.at);
      run.end();
      if (servedAged(s, Date.now())) aged.push(a);
    }),
  );
  // The server was reading new ones behind that answer: ask once more for them.
  if (again && aged.length) setTimeout(() => void loadMany(aged, false, false), AGAIN_MS);
}

export type AllHoldings = {
  /** Every network counted, with the account's address there; one with no account of its own is left out. */
  accounts: Account[];
  rows: (HoldingData & {network: Network})[];
  total: number;
  /** Every network has answered or has saved figures, or the slow ones were waited for long enough. */
  ready: boolean;
  /** At least one network has figures: without any, the total is unknown rather than zero. */
  known: boolean;
  /** Networks whose latest figure is not in the total; empty while the first read is still out. */
  missing: Network[];
  loading: boolean;
  /** `wallet`: that one's, where it is of several. */
  slotOf: (n: Network, wallet?: number) => HoldingData[] | null;
  /** One wallet's part of the total, by its entry; null when none of its networks has figures. */
  totalOf: (wallet: number) => number | null;
  refresh: () => void;
};

export function useAllHoldings(on: boolean): AllHoldings {
  const networks = useAllNetworks();
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.activeIndex);
  const modes = useAccountModes((s) => s.modes);
  const kind = useDefaultAccount((s) => s.kind);
  const general = useGeneralWallet((s) => s.enabled);
  const hidden = useHiddenWallets((s) => s.hidden);
  const at = useNetwork((s) => s.network);
  const list = networks.join(',');
  const accounts = useMemo(
    () =>
      (list ? (list.split(',') as Network[]) : []).flatMap((network) => {
        const address = readAddressOn(network);
        return address ? [{network, address, isVault: accountOn(network).kind === 'vault' && !isWalletAddress(address)}] : [];
      }),
    // What accountOn reads, so the addresses follow the wallet in front.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, at, vaults, front, modes, kind, general, hidden],
  );
  return useHoldings(accounts, on);
}

/** The same of several wallets together, on `networks`: each row says whose it is (`wallet`). */
export function useWalletsHoldings(wallets: {index: number; address: Address}[], networks: Network[], on: boolean): AllHoldings {
  const list = networks.join(',');
  const accounts = useMemo(
    () => accountsOn(wallets, list ? (list.split(',') as Network[]) : []),
    [wallets, list],
  );
  return useHoldings(accounts, on);
}

const accountsOn = (wallets: {index: number; address: Address}[], networks: Network[]): Account[] =>
  wallets.flatMap((w) => networks.map((network) => ({network, address: w.address, isVault: !isWalletAddress(w.address), wallet: w.index})));

/** Only its own accounts' slots: one read for another account draws nothing here again. */
const useSlotsOf = (accounts: Account[]) => useSlots(useShallow((s) => accounts.map((a) => s.byKey[keyOf(a.network, a.address)])));

/** Read what `wallets` hold where that is older than a few minutes: for what is outside the pages, which reads as they are opened. */
export function readHeld(wallets: {index: number; address: Address}[], networks: Network[]): void {
  const due = accountsOn(wallets, networks).filter((a) => {
    const slot = useSlots.getState().byKey[keyOf(a.network, a.address)];
    return !slot || (!slot.loading && Date.now() - slot.at >= REFRESH_MS);
  });
  if (due.length) void loadMany(due);
}

/** What they hold together, as last read or saved; null until any of it is known. Reads nothing, and needs no page round it. */
export function useHeldTotal(wallets: {index: number; address: Address}[], networks: Network[]): number | null {
  const list = networks.join(',');
  const accounts = useMemo(() => accountsOn(wallets, list ? (list.split(',') as Network[]) : []), [wallets, list]);
  const slots = useSlotsOf(accounts);
  return useMemo(() => {
    const its = joinNetworks(accounts.map((a, i) => ({network: a.network, stale: false, rows: slots[i] ? slots[i].rows : savedRows(keyOf(a.network, a.address))})));
    return its.known ? its.total : null;
  }, [accounts, slots]);
}

function useHoldings(accounts: Account[], on: boolean): AllHoldings {
  const vaults = useVaults((s) => s.vaults);
  const sig = accounts.map((a) => keyOf(a.network, a.address)).join(',');
  const own = useSlotsOf(accounts);
  // Later keys learnt after an unlock or an import: whose the wallet is on each network is asked again.
  const laterKeys = useRotationStore((s) => s.keys);

  const loadAll = useCallback(
    (maxAge: number, fresh = false) => {
      const due = accounts.filter((a) => {
        const slot = useSlots.getState().byKey[keyOf(a.network, a.address)];
        return !(slot && Date.now() - slot.at < maxAge) && !(slot?.loading && !fresh);
      });
      if (due.length) void loadMany(due, fresh);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sig],
  );
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      loadAll(STALE_MS);
      const timer = setInterval(() => AppState.currentState === 'active' && loadAll(REFRESH_MS), REFRESH_MS / 2);
      const sub = AppState.addEventListener('change', (st) => st === 'active' && loadAll(STALE_MS));
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [on, loadAll]),
  );
  // One of this phone's transactions settling moved a balance on its network: read that one again.
  const settled = usePending((s) =>
    s.txs.filter((t) => t.status === 'confirmed').map((t) => `${t.network}:${t.settledAt ?? 0}`).sort().join(','),
  );
  const [seen, setSeen] = useState(settled);
  useEffect(() => {
    if (!on || settled === seen) return;
    const before = new Set(seen.split(','));
    const moved = new Set(settled.split(',').filter((x) => !before.has(x)).map((x) => x.split(':')[0]));
    setSeen(settled);
    for (const a of accounts) {
      const key = keyOf(a.network, a.address);
      if (!moved.has(a.network) || readFor.get(key) === settled) continue;
      readFor.set(key, settled);
      void load(a, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, settled, sig]);

  const slots = useMemo(
    () =>
      accounts.map((a, i) => {
        const key = keyOf(a.network, a.address);
        const slot = own[i] ?? {rows: savedRows(key), stale: true, loading: true, at: 0, from: 0};
        return {network: a.network as string, wallet: a.wallet, ...slot, rows: slot.rows && markViewOnly(a.wallet == null ? slot.rows : slot.rows.map((r) => ({...r, wallet: a.wallet})), ownerOnPhone)};
      }),
    // What ownerOnPhone reads: the wallets on the phone and the later keys known.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accounts, own, vaults, laterKeys],
  );
  const joined = useMemo(() => joinNetworks(slots), [slots]);
  const waiting = slots.some((s) => s.rows == null && s.at === 0);
  const [waited, setWaited] = useState('');
  useEffect(() => {
    if (!on || !waiting) return;
    const timer = setTimeout(() => setWaited(sig), WAIT_MS);
    return () => clearTimeout(timer);
  }, [on, waiting, sig]);
  const ready = !waiting || waited === sig;
  // Saved figures with their first read still out are not worth a warning yet: only what failed or is late.
  const late = new Set(slots.filter((s) => s.stale && (s.at > 0 || (s.rows == null && waited === sig))).map((s) => s.network));
  return {
    accounts,
    rows: joined.rows as AllHoldings['rows'],
    total: joined.total,
    ready,
    known: joined.known || accounts.length === 0,
    missing: [...new Set(joined.missing)].filter((n) => late.has(n)) as Network[],
    loading: slots.some((s) => s.loading),
    slotOf: (n, wallet) => slots.find((s) => s.network === n && (wallet == null || s.wallet === wallet))?.rows ?? null,
    totalOf: (wallet) => {
      const its = joinNetworks(slots.filter((s) => s.wallet === wallet));
      return its.known ? its.total : null;
    },
    refresh: () => loadAll(0, true),
  };
}
