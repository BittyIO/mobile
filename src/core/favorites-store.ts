import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';
import {ASSETS} from '@/core/assets';
import {sameWalletAs, useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {groupOf} from '@/core/wallet-groups';
import type {Network} from '@/core/chain';
import {displaySymbol} from '@/core/format';
import {eachOnce, shareLists, type NetworkLists, type Shared} from '@/core/shared-lists';

/**
 * The watch lists Home shows, and what is on each.
 *
 * The Overview answers "what do I hold", and on a network with two dozen tokenized stocks that is
 * a page of empty rows unless the user says which ones they care about. Browsing the full catalog
 * is the Trade tab's job; starring one there is what puts it on the list in front.
 *
 * There can be SEVERAL lists — "Stables", "Majors", whatever the user needs — with one of them in
 * front at a time. A star always acts on the list in front, so every hook here reads through the
 * active list and the screens that call them did not have to learn about the rest.
 *
 * One set for EVERY NETWORK, and per ACCOUNT (core/wallet-groups): the same whichever of its wallets is in
 * front. An asset is on a list, not an asset of one network: all of them show the same lists, each with what
 * it offers of them.
 *
 * Defaults are the assets any vault is expected to hold: the dollars it is funded in and the two
 * crypto majors. They are a DEFAULT and not a floor — a list the user has emptied stays empty.
 */
const DEFAULTS = ['USDC', 'USDT', 'USDG', 'WETH', 'cbBTC', 'WBTC', 'WTRX', 'WBNB', 'BTCB'];

export type WatchList = {
  id: string;
  /** What the user called it. Empty means "not named", and the UI falls back to "Watch list". */
  name: string;
  symbols: string[];
  /**
   * A list the app made (see {seedStocks}). Unnamed, it is called what it is in the language on
   * screen — "Stocks", "股票" — and only a name the owner types is stored.
   */
  preset?: 'stocks';
  /**
   * What the owner ticked themselves, on "Assets". A seeded default that {quietWhenEmpty} leaves
   * off while empty (WBTC, the smart wallet's ETH) shows once it is in here: a tick is a request to
   * see the row, and it was ticked in the editor yet missing from the Overview.
   */
  picked?: string[];
};

/**
 * Seeded onto "Assets" but left off it while empty, unless the owner ticked it ({WatchList.picked}):
 * WBTC in either account, and ETH in the smart wallet, which is funded in dollars and pays its fees
 * from them. Held, they show as always.
 */
export const quietWhenEmpty = (symbol: string, walletOn: boolean): boolean =>
  assetId(symbol) === 'WBTC' || (!walletOn && assetId(symbol) === 'ETH');

/** Which asset a symbol is, whatever network it is written for: WETH and BNB Chain's ETH are one. */
export const assetId = (symbol: string): string => displaySymbol(symbol).toUpperCase();
const hasAsset = (symbols: string[] | undefined, symbol: string) => !!symbols?.some((s) => assetId(s) === assetId(symbol));

/**
 * Whether `symbol` is on `list` as the owner sees it — ticked in the editor, a row when empty. A
 * quiet default on "Assets" counts only once picked, so the editor never shows a tick for a row
 * the Overview leaves off.
 */
export function listHas(list: WatchList | undefined, symbol: string, walletOn: boolean): boolean {
  if (!list || !hasAsset(list.symbols, symbol)) return false;
  return !isAssetsList(list.id) || !quietWhenEmpty(symbol, walletOn) || hasAsset(list.picked, symbol);
}

const store = new MMKV({id: 'bitty.favorites'});
const accountKey = (account: string) => `account:${account}`;
const frontKey = (account: string) => `account.front:${account}`;
const seededKey = (n: Network, account: string) => `account.seeded:${n}:${account}`;
// Each wallet's own lists, from before they were its account's. Read once and left where they are.
const sharedKey = (wallet: string) => `all:${wallet}`;
const sharedFrontKey = (wallet: string) => `all:active:${wallet}`;
const sharedSeededKey = (n: Network, wallet: string) => `all:seeded:${n}:${wallet}`;
// Each network's own lists, from before they were shared. Read once and left where they are.
const listsKey = (n: Network, v: number) => `lists:${n}:v${v}`;
const orderKey = (n: Network, v: number, id: string) => `order:${n}:${id}:v${v}`;
/**
 * Storage from before the lists were per vault, read by VAULT 0 only.
 *
 * Index 0 is the vault that existed before there was more than one, so its lists are the ones
 * already on the device: inheriting them there keeps an upgrading install exactly as it was,
 * while a second vault starts from the defaults rather than from someone else's arrangement.
 */
const beforeListsKey = (n: Network) => `lists:${n}`;
const beforeOrderKey = (n: Network, id: string) => `order:${n}:${id}`;
// Pre-multi-list storage, read once so an existing install keeps its stars and its arrangement.
const legacyKey = (n: Network) => `fav:${n}`;
// Set once the Stocks list has been offered, so a list the owner deleted is never put back.
const stocksSeededKey = (n: Network, v: number) => `seeded:stocks2:${n}:v${v}`;

/**
 * The first list is not a list the user curated — it is the vault itself.
 *
 * It shows everything held whether or not it has been starred, so a balance can never go missing
 * because of how someone arranged their lists, and it cannot be renamed or deleted: every other
 * list is a deliberate subset, and there has to be one view that is not.
 */
export const DEFAULT_LIST_ID = 'default';
export const isAssetsList = (id: string | undefined) => id === DEFAULT_LIST_ID;

const parseArray = (raw: string | undefined): string[] | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : null;
  } catch {
    return null;
  }
};

const NETWORKS = Object.keys(ASSETS) as Network[];

/** What one network had saved for one entry of the vault list, or null. */
function savedFor(network: Network, vault: number): NetworkLists<WatchList> | null {
  let lists: WatchList[] = [];
  try {
    const raw = store.getString(listsKey(network, vault)) ?? (vault === 0 ? store.getString(beforeListsKey(network)) : undefined);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(parsed)) lists = parsed as WatchList[];
  } catch {
    // Unreadable: as if nothing had been saved.
  }
  const legacy = !lists.length && vault === 0 ? parseArray(store.getString(legacyKey(network))) : null;
  if (legacy) lists = [{id: DEFAULT_LIST_ID, name: '', symbols: legacy}];
  if (!lists.length) return null;
  const orderOf = (id: string) =>
    parseArray(store.getString(orderKey(network, vault, id))) ??
    (vault === 0 ? parseArray(store.getString(beforeOrderKey(network, id))) : null) ??
    [];
  return {lists, order: Object.fromEntries(lists.map((l) => [l.id, orderOf(l.id)])), have: ASSETS[network].map((a) => a.symbol)};
}

/** The entries of the vault list that are the same wallet as `index`, itself first. */
const entriesOf = (index: number): number[] => [index, ...sameWalletAs(index).map((v) => v.index).filter((i) => i !== index)];

/**
 * What this device has WRITTEN DOWN for a wallet, with no defaults filled in, or null: importing a
 * list from another account must not offer the app's own defaults as a list someone made there.
 */
function writtenBy(index: number): Shared<WatchList> | null {
  // Under its number when its address was not known yet.
  for (const key of [walletKeyOf(index), ...entriesOf(index).map((i) => `v${i}`)]) {
    const saved = read(sharedKey(key));
    if (saved) return saved;
  }
  const before = NETWORKS.flatMap((n) => entriesOf(index).map((i) => savedFor(n, i))).filter((x) => x != null);
  return before.length ? shareLists(before, DEFAULTS, DEFAULT_LIST_ID, assetId) : null;
}

const read = (key: string): Shared<WatchList> | null => {
  try {
    const raw = store.getString(key);
    const parsed = raw ? (JSON.parse(raw) as Partial<Shared<WatchList>>) : null;
    if (parsed && Array.isArray(parsed.lists) && parsed.lists.length) return {lists: parsed.lists, order: parsed.order ?? {}};
  } catch {
    // Unreadable: as if nothing had been saved.
  }
  return null;
};

/** Each wallet of `account` once, by an entry of it: the one in front first. */
function walletsIn(account: string): number[] {
  const {vaults, activeIndex} = useVaults.getState();
  const seen = new Set<string>();
  return [...vaults]
    .sort((a, b) => Number(b.index === activeIndex) - Number(a.index === activeIndex))
    .filter((v: VaultRef) => groupOf(v, vaults) === account && !seen.has(walletKeyOf(v.index)) && !!seen.add(walletKeyOf(v.index)))
    .map((v) => v.index);
}

/** The account's own; until it has any, its wallets' from before put together. Null: nothing was ever made. */
function written(account: string): Shared<WatchList> | null {
  const own = read(accountKey(account));
  if (own) return own;
  const before = walletsIn(account).flatMap((i) => writtenBy(i) ?? []);
  return before.length ? shareLists(before.map((x) => ({...x, have: DEFAULTS})), DEFAULTS, DEFAULT_LIST_ID, assetId) : null;
}

/** The lists saved for an account, for copying one from it. */
export const storedLists = (account: string): WatchList[] => written(account)?.lists ?? [];

type State = {
  lists: WatchList[];
  /** Which list is in front. */
  active: string;
  /**
   * The order the user dragged a list into, by asset ({assetId}), keyed by list.
   *
   * Empty until they move something. An asset missing from it — a newly starred one, or one that
   * arrived with the catalog — means the arrangement no longer covers the list.
   */
  order: Record<string, string[]>;
  /**
   * Star or unstar, on the list in front. `on`: whether it reads as starred now ({listHas}) — a
   * quiet default is in the list yet reads off, and a tap on it stars it rather than removing it.
   */
  toggle: (symbol: string, on?: boolean) => void;
  /** The order of the list `id`. */
  setOrder: (symbols: string[], id: string) => void;
  select: (id: string) => void;
  /** Append an empty list and put it in front. Returns its id. */
  add: (name: string) => string;
  rename: (id: string, name: string) => void;
  /**
   * The lists in another order, by id; Assets stays first. An unnamed one goes by its place ("Watch list #2"), so
   * `labels` says what each reads as now: it keeps that as its name, and is seen to have moved.
   */
  arrange: (ids: string[], labels: Record<string, string>) => void;
  /** Delete a list. The last one is never removed — there has to be something to star onto. */
  remove: (id: string) => void;
  /** Re-read the lists from disk, for the account that is now in front. */
  reload: () => void;
  /**
   * A list of stocks behind the lists already there, once per account, from the first network in
   * front that trades them: nothing else on the Overview says it does. Deleted, it stays deleted. A
   * network none of whose stocks are on it adds its own, once, so the list is not empty there.
   */
  seedStocks: (network: Network, symbols: string[]) => void;
};

/** The account whose lists are loaded and written. */
let account = '';

function accountInFront(): string {
  const {vaults, activeIndex} = useVaults.getState();
  const v = vaults.find((x) => x.index === activeIndex) ?? vaults[0];
  return v ? groupOf(v, vaults) : '';
}

function load(): Pick<State, 'lists' | 'active' | 'order'> {
  account = accountInFront();
  const saved = written(account);
  if (saved && !store.contains(accountKey(account))) store.set(accountKey(account), JSON.stringify(saved));
  const lists = saved?.lists ?? [{id: DEFAULT_LIST_ID, name: '', symbols: DEFAULTS}];
  const {activeIndex} = useVaults.getState();
  const front = store.getString(frontKey(account)) ?? [walletKeyOf(activeIndex), `v${activeIndex}`].map((w) => store.getString(sharedFrontKey(w))).find((x) => x != null);
  return {lists, order: saved?.order ?? {}, active: lists.find((l) => l.id === front)?.id ?? lists[0].id};
}

const seeded = (n: Network): boolean =>
  !!store.getBoolean(seededKey(n, account)) ||
  walletsIn(account).some(
    (w) => !!store.getBoolean(sharedSeededKey(n, walletKeyOf(w))) || entriesOf(w).some((i) => !!store.getBoolean(sharedSeededKey(n, `v${i}`)) || !!store.getBoolean(stocksSeededKey(n, i))),
  );

export const useFavorites = create<State>((set, get) => {
  const keep = (next: Partial<Pick<State, 'lists' | 'order'>>) => {
    set(next);
    const {lists, order} = get();
    store.set(accountKey(account), JSON.stringify({lists, order}));
  };
  const inFront = () => get().lists.find((l) => l.id === get().active) ?? get().lists[0];

  return {
    ...load(),

    toggle: (symbol, on) => {
      const cur = inFront();
      if (!cur) return;
      const id = assetId(symbol);
      const has = on ?? hasAsset(cur.symbols, symbol);
      const others = cur.symbols.filter((s) => assetId(s) !== id);
      const symbols = has ? others : [...others, symbol];
      const rest = (cur.picked ?? []).filter((s) => assetId(s) !== id);
      const picked = has ? rest : [...rest, symbol];
      keep({lists: get().lists.map((l) => (l.id === cur.id ? {...l, symbols, picked: picked.length ? picked : undefined} : l))});
    },

    setOrder: (symbols, id) => {
      keep({order: {...get().order, [id]: symbols.map(assetId)}});
    },

    select: (id) => {
      store.set(frontKey(account), id);
      set({active: id});
    },

    add: (name) => {
      const id = `l${Date.now().toString(36)}`;
      keep({lists: [...get().lists, {id, name: name.trim(), symbols: []}]});
      get().select(id);
      return id;
    },

    rename: (id, name) => {
      // Enforced here, not only by hiding the control: "Assets" is a view of the vault, and a
      // renamed one would stop being recognisable as the list that cannot lose a balance.
      if (isAssetsList(id)) return;
      keep({lists: get().lists.map((l) => (l.id === id ? {...l, name: name.trim()} : l))});
    },

    arrange: (ids, labels) => {
      const all = get().lists;
      const at = (l: WatchList) => (isAssetsList(l.id) ? -1 : ids.includes(l.id) ? ids.indexOf(l.id) : ids.length);
      keep({lists: [...all].sort((a, b) => at(a) - at(b)).map((l) => (l.name || l.preset || isAssetsList(l.id) ? l : {...l, name: labels[l.id] ?? ''}))});
    },

    remove: (id) => {
      const all = get().lists;
      if (all.length <= 1 || isAssetsList(id)) return;
      const lists = all.filter((l) => l.id !== id);
      const {[id]: _gone, ...order} = get().order;
      keep({lists, order});
      if (get().active === id) get().select(lists[0].id);
    },

    reload: () => set(load()),

    seedStocks: (network, symbols) => {
      if (!symbols.length || seeded(network)) return;
      const before = NETWORKS.some(seeded);
      store.set(seededKey(network, account), true);
      const list = get().lists.find((l) => l.preset === 'stocks');
      if (list) {
        if (symbols.some((s) => hasAsset(list.symbols, s))) return;
        keep({lists: get().lists.map((l) => (l === list ? {...l, symbols: eachOnce([...l.symbols, ...symbols], assetId)} : l))});
      } else if (!before) {
        keep({lists: [...get().lists, {id: `l${Date.now().toString(36)}`, name: '', symbols, preset: 'stocks' as const}]});
      }
    },
  };
});

/**
 * Another account is another set of lists. Here rather than in a screen, because three of them read
 * the lists and Home is not always on top when the account changes. Synchronous, so the first
 * render after it already has the new account's. Another wallet of the same account is no change.
 */
useVaults.subscribe(() => {
  if (accountInFront() !== account) useFavorites.getState().reload();
});

/** Only the lists of the accounts `ids` stay: those of an account gone from the phone go. */
export function keepListsOf(ids: string[]): void {
  // The phone starts over: those from earlier versions go too, or a new wallet would read them as its own.
  if (!ids.length) store.clearAll();
  for (const key of store.getAllKeys()) {
    const of = /^account(?:\.front|\.seeded:[^:]+)?:(.*)$/.exec(key)?.[1];
    if (of != null && !ids.includes(of)) store.delete(key);
  }
  if (!ids.includes(account)) useFavorites.getState().reload();
}

/** Whether there is any of `lists` to show, Assets apart: one the owner made, or the app's own Stocks, with something on it. */
export const hasWatchList = (lists: WatchList[]): boolean => lists.some((l) => !isAssetsList(l.id) && l.symbols.length > 0);

/** The label to show: what the user named it, or the generic one. */
export const watchListLabel = (l: WatchList | undefined, fallback: string) => l?.name || fallback;

/**
 * What a list is called while it has no name of its own: "Assets", a preset's own name, or
 * "Watch list #2". The placeholder of the title field, and the label wherever the list is shown.
 */
export function unnamedListLabel(lists: WatchList[], l: WatchList | undefined, t: (key: string, params?: Record<string, string | number>) => string): string {
  if (isAssetsList(l?.id)) return t('mobile.home.all_assets');
  if (l?.preset === 'stocks') return t('mobile.home.stocks_list');
  return t('mobile.home.watch_list_n', {n: watchListNumber(lists, l?.id ?? '')});
}

/**
 * The number an unnamed list is shown as — "Watch list #2".
 *
 * Counted among the user's OWN lists, so "Assets" does not take the number 1: it is never shown
 * numbered, and letting it occupy a place would make the first list anyone creates number 2.
 * Positional rather than stored, so deleting a list renumbers the rest instead of leaving a gap.
 */
export const watchListNumber = (lists: WatchList[], id: string): number =>
  lists.filter((l) => !isAssetsList(l.id)).findIndex((l) => l.id === id) + 1;

/**
 * A list's rows in its order: the one the owner dragged them into for as long as it names every row, else the
 * biggest market cap first.
 */
export function arranged<T extends {symbol: string}>(items: T[], order: string[], capOf: (item: T) => number): T[] {
  const rank = new Map(order.map((s, i) => [assetId(s), i]));
  const byHand = items.length > 0 && items.every((x) => rank.has(assetId(x.symbol)));
  return [...items].sort((a, b) => (byHand ? rank.get(assetId(a.symbol))! - rank.get(assetId(b.symbol))! : 0) || capOf(b) - capOf(a));
}

/**
 * The order to keep once the rows on show, `visible`, were dragged into theirs: with those of the list's `symbols` not
 * on show (switched off, or of another network), each still behind the one it was behind in `before`.
 */
export function withHidden(symbols: string[], before: string[], visible: string[]): string[] {
  const out = visible.map(assetId);
  const ids = symbols.map(assetId);
  const hidden = ids.filter((id) => !out.includes(id));
  if (!hidden.length) return out;
  const prev = before.map(assetId);
  const seq = [...prev.filter((id) => ids.includes(id)), ...ids.filter((id) => !prev.includes(id))];
  for (const h of hidden) {
    let at = -1;
    for (let j = seq.indexOf(h) - 1; j >= 0 && at < 0; j--) at = out.indexOf(seq[j]);
    out.splice(at + 1, 0, h);
  }
  return out;
}

/** Every list, and the controls for them. */
export function useWatchLists() {
  const lists = useFavorites((s) => s.lists);
  const activeId = useFavorites((s) => s.active);
  return {
    lists,
    activeId,
    active: lists.find((l) => l.id === activeId) ?? lists[0],
    select: useFavorites((s) => s.select),
    add: useFavorites((s) => s.add),
    rename: useFavorites((s) => s.rename),
    arrange: useFavorites((s) => s.arrange),
    remove: useFavorites((s) => s.remove),
  };
}

/**
 * The assets ({assetId}) on the list in front — unless that list is the app's own Stocks preset.
 *
 * The seeded Stocks list is what the app chose to show, not something the owner picked, so a picker
 * asking "what does this user care about" must not read seven stocks they never touched as theirs.
 */
export function useChosenSet(): Set<string> {
  const {active} = useWatchLists();
  return new Set(active && active.preset !== 'stocks' ? active.symbols.map(assetId) : []);
}

/** Is this asset on the list in front? Subscribes, so a star toggles the Overview immediately. */
export function useIsFavorite(symbol: string | undefined): boolean {
  const {active} = useWatchLists();
  return !!symbol && hasAsset(active?.symbols, symbol);
}
