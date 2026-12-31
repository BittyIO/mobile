import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';

/** What an account's Home can show under its total, which is always there; in the order offered. */
export const HOME_WIDGETS = ['actions', 'wallets', 'assets', 'watchlist', 'activity'] as const;
export type HomeWidget = (typeof HOME_WIDGETS)[number];

/** Home until its owner edits it; with the Watch list where there is one (core/widgets-of). The wallets are at its top left. */
export const HOME_AS_MADE: HomeWidget[] = ['actions', 'assets'];

/** The widgets of each wallet, by its id (core/group-rule), and of each of its accounts ({accountWidgets}), from the top down. Nothing until they are edited. */
const store = new MMKV({id: 'bitty.home-widgets'});

/** Quick actions are always there, and first: the foot of the total's own card. Home left without them gets them back. */
const actionsFirst = (on: HomeWidget[]): HomeWidget[] => ['actions', ...on.filter((w) => w !== 'actions')];

function read(id: string): HomeWidget[] {
  try {
    const saved: unknown = JSON.parse(store.getString(id) ?? '');
    // Each once, and none this version does not have.
    const known = (list: unknown[]) => [...new Set(list)].filter((w): w is HomeWidget => (HOME_WIDGETS as readonly unknown[]).includes(w));
    // A bare list is from when the wallets were always there, over the rest, and not on it.
    if (Array.isArray(saved)) return actionsFirst(known(['actions', 'wallets', ...saved]));
    const {on, v} = saved as {on?: unknown; v?: unknown};
    // From before Send and the rest were only here: Quick actions are added, once.
    if (Array.isArray(on)) return actionsFirst(known(v === 2 ? on : ['actions', ...on]));
  } catch {
    // Unreadable: as if never edited.
  }
  return HOME_AS_MADE;
}
const load = (): Record<string, HomeWidget[]> => Object.fromEntries(store.getAllKeys().map((id) => [id, read(id)]));

export const useHomeWidgets = create<{of: Record<string, HomeWidget[]>; set: (id: string, widgets: HomeWidget[]) => void}>((set) => ({
  of: load(),
  set: (id, widgets) => {
    store.set(id, JSON.stringify({on: actionsFirst(widgets), v: 2}));
    set({of: load()});
  },
}));

/** One more, last; Quick actions go first once kept. */
export const withWidget = (now: HomeWidget[], widget: HomeWidget): HomeWidget[] => [...now.filter((w) => w !== widget), widget];

/** As Home shows them, a section each; Assets and the Watch list share one, Assets first, where the first of them is. */
export function widgetSections(on: HomeWidget[]): HomeWidget[][] {
  const pair: HomeWidget[] = ['assets', 'watchlist'];
  if (!pair.every((w) => on.includes(w))) return on.map((w) => [w]);
  const at = on.findIndex((w) => pair.includes(w));
  return on.flatMap((w, i) => (i === at ? [pair] : pair.includes(w) ? [] : [[w]]));
}

/** The ones that are a list: with rows to limit. */
export type ListWidget = Exclude<HomeWidget, 'actions' | 'wallets'>;

/** The most rows each may show at first; 0 is all of them. */
export const ROWS: Record<ListWidget, number[]> = {assets: [5, 10, 0], watchlist: [5, 10, 0], activity: [3, 5, 10, 20]};
/** How far back Activity may go. */
export const DAYS = [3, 7, 30, 90];
export type WidgetOptions = {rows: number; /** Assets only: leaves off what is worth next to nothing. */ hideSmall: boolean; /** Activity only. */ days: number};
const AS_MADE: Record<ListWidget, WidgetOptions> = {
  assets: {rows: 0, hideSmall: true, days: 7},
  watchlist: {rows: 0, hideSmall: true, days: 7},
  activity: {rows: 3, hideSmall: true, days: 7},
};

type Chosen = Partial<Record<ListWidget, Partial<WidgetOptions>>>;
/** What was chosen by the gears of Edit widgets, by account. Kept while a widget is off Home. */
const optionStore = new MMKV({id: 'bitty.home-widget-options'});
const readOptions = (id: string): Chosen => {
  try {
    return (JSON.parse(optionStore.getString(id) ?? '') as Chosen | null) ?? {};
  } catch {
    return {};
  }
};
const loadOptions = (): Record<string, Chosen> => Object.fromEntries(optionStore.getAllKeys().map((id) => [id, readOptions(id)]));

export const useWidgetOptions = create<{of: Record<string, Chosen>; set: (id: string, widget: ListWidget, change: Partial<WidgetOptions>) => void}>((set, get) => ({
  of: loadOptions(),
  set: (id, widget, change) => {
    const now = get().of[id] ?? {};
    optionStore.set(id, JSON.stringify({...now, [widget]: {...now[widget], ...change}}));
    set({of: loadOptions()});
  },
}));

export const widgetOptions = (chosen: Chosen | undefined, widget: ListWidget): WidgetOptions => ({...AS_MADE[widget], ...chosen?.[widget]});
/** The first `n`; 0 is all. */
export const firstRows = <T,>(list: T[], n: number): T[] => (n ? list.slice(0, n) : list);

/** The Assets widget shows what is worth more than this, in dollars, unless told to show all. */
const LEAST_USD = 0.1;
/** One with no price is kept: a price that did not come must not hide what may be worth a lot. */
export const worthShowing = <T extends {usd: number | null}>(rows: T[]): T[] => rows.filter((r) => r.usd == null || r.usd > LEAST_USD);

/** Always on the Assets widget, held or not: what money comes in as, with what it could earn. */
export const DOLLARS = ['USDC', 'USDT'] as const;
/** `shown` with each of those it lacks after it: its own row, were it small or past the number shown, else the empty one. */
export function withDollars<T extends {symbol: string}>(shown: T[], all: T[], empty: T[]): T[] {
  return [...shown, ...DOLLARS.flatMap((d) => (shown.some((r) => r.symbol === d) ? [] : (all.find((r) => r.symbol === d) ?? empty.find((r) => r.symbol === d) ?? [])))];
}

/** What the Quick actions widget can have, in the order offered. Activity is not one: its icon is by the total, after the eye. */
export const QUICK_ACTIONS = ['send', 'receive', 'earn', 'trade', 'bridge', 'security'] as const;
export type QuickAction = (typeof QUICK_ACTIONS)[number];
/** Those it has until its owner chooses: what is done with money, all seen at once. Bridge is a tab of Trade's page; the rest Home has elsewhere. */
const ACTIONS_AS_MADE: readonly QuickAction[] = ['send', 'receive', 'earn', 'trade'];
const actionStore = new MMKV({id: 'bitty.home-actions'});
/** Before a choice made since Earn and Trade were among them; one from before is let go, once, for them. */
const NOW = '4|';
const loadActions = (): Record<string, QuickAction[]> =>
  Object.fromEntries(
    actionStore.getAllKeys().flatMap((id) => {
      const saved = actionStore.getString(id) ?? '';
      if (!saved.startsWith(NOW)) return [];
      return [[id, [...new Set(saved.slice(NOW.length).split(','))].filter((a): a is QuickAction => (QUICK_ACTIONS as readonly string[]).includes(a))]];
    }),
  );

export const useQuickActions = create<{of: Record<string, QuickAction[]>; set: (id: string, actions: QuickAction[]) => void}>((set) => ({
  of: loadActions(),
  set: (id, actions) => {
    actionStore.set(id, NOW + actions.join(','));
    set({of: loadActions()});
  },
}));

/** The ones the widget shows, of those there are (`offered`: a normal wallet has no security of its own, and Earn may be off for all); never none. */
export function shownActions(chosen: QuickAction[] | undefined, offered: readonly QuickAction[]): QuickAction[] {
  const its = (chosen ?? []).filter((a) => offered.includes(a));
  return its.length ? its : ACTIONS_AS_MADE.filter((a) => offered.includes(a));
}

/** Wallets whose Home is of one of their accounts, the one in front, until All accounts is chosen again (core/home-view). By the wallet's id. */
const oneStore = new MMKV({id: 'bitty.home-one'});
export const useHomeOne = create<{of: string[]; set: (id: string, one: boolean) => void}>((set) => ({
  of: oneStore.getAllKeys(),
  set: (id, one) => {
    if (one) oneStore.set(id, '1');
    else oneStore.delete(id);
    set({of: oneStore.getAllKeys()});
  },
}));
/** Where one account's own widgets and their options are kept, by its address or entry (vault-store `walletKeyOf`): apart from its wallet's, which are All accounts'. */
export const accountWidgets = (key: string): string => `account:${key}`;

/** The most wallets the card on Home shows. */
export const MOST_WALLETS = 3;
/** The ones chosen for it, by account: their addresses, in the order shown. Nothing until they are chosen. */
const walletStore = new MMKV({id: 'bitty.home-wallets'});
const loadWallets = (): Record<string, string[]> => Object.fromEntries(walletStore.getAllKeys().map((id) => [id, (walletStore.getString(id) ?? '').split(',').filter(Boolean)]));

export const useWidgetWallets = create<{of: Record<string, string[]>; set: (id: string, addresses: string[]) => void}>((set) => ({
  of: loadWallets(),
  set: (id, addresses) => {
    walletStore.set(id, addresses.map((a) => a.toLowerCase()).join(','));
    set({of: loadWallets()});
  },
}));

/** The ones the widget shows: those chosen, else (or with none of them left) the first of the account. */
export function shownWallets<T extends {address: string}>(wallets: T[], chosen: string[] = []): T[] {
  const its = chosen.flatMap((a) => wallets.find((w) => w.address.toLowerCase() === a) ?? []);
  return (its.length ? its : wallets).slice(0, MOST_WALLETS);
}

/** Only what is kept for `ids` stays: that of an account gone from the phone goes. */
export function keepWidgetsOf(ids: string[]): void {
  for (const kept of [store, optionStore, walletStore, actionStore, oneStore]) for (const id of kept.getAllKeys()) if (!ids.includes(id)) kept.delete(id);
  useHomeWidgets.setState({of: load()});
  useWidgetOptions.setState({of: loadOptions()});
  useWidgetWallets.setState({of: loadWallets()});
  useQuickActions.setState({of: loadActions()});
  useHomeOne.setState({of: oneStore.getAllKeys()});
}
