import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';
import {setWalletSetting, walletSetting} from '@/core/wallet-settings';
import type {Network} from '@/core/chain';

// The network chosen is each wallet's own (core/wallet-settings). Here: what the whole app was on before
// that, where a wallet that never chose starts.
const store = new MMKV({id: 'bitty.network'});
const KEY = 'network';
/** Which testnet a wallet was last on, apart: off the testnets, it is back on the network it had. */
const TEST_KEY = 'network.testnets';
/** Whether the whole app is on the testnets (Settings › Network › All testnets): always the kind of the network in front. */
const ON_TESTNETS_KEY = 'on_testnets';
/** Where the Tron wallet, now removed, kept which Tron chain was in front. Read once, to move off it. */
const TRON_KEY = 'tron';

type NetworkState = {
  /** The chain every vault screen talks to — Tron Nile among them. */
  network: Network;
  /** Settings › Network › Show networks (see {isShown}). */
  shown: Shown;
  setNetwork: (n: Network) => void;
  setShown: (n: Network, on: boolean) => void;
};

/** Testnets: offered, but hidden from the network picker until the user turns them on. */
export const TESTNETS: ReadonlySet<Network> = new Set<Network>(['sepolia', 'base-sepolia', 'tron-nile']);
export type NetworkKind = 'mainnets' | 'testnets';
export const kindOf = (n: Network): NetworkKind => (TESTNETS.has(n) ? 'testnets' : 'mainnets');

/**
 * Settings › Network › Show networks: which networks the picker lists, one stored switch each, for the
 * whole app. Unset means the default — on, except a testnet.
 */
const SHOWN_KEY = 'shown';
type Shown = Partial<Record<Network, boolean>>;
const readShown = (): Shown => {
  try {
    return JSON.parse(store.getString(SHOWN_KEY) ?? '{}') as Shown;
  } catch {
    return {};
  }
};
export const isShown = (shown: Shown, n: Network): boolean => shown[n] ?? !TESTNETS.has(n);

/**
 * Tron (mainnet and Nile) in this build. Off: the app ships the EVM chains only — the picker,
 * Settings › Network, RPC nodes, bridge and payee destinations never offer Tron (and so neither
 * SunSwap nor energy rental nor TRX staking), and a phone left on Tron opens on Ethereum. The Tron
 * code stays in place; only the way in is closed.
 */
export const TRON_ENABLED = false;

/** Every vault network, listed in the picker or not (see {useNetworks}), in the picker's order. */
export const NETWORKS: Network[] = (
  ['mainnet', 'tron', 'base', 'arbitrum', 'bsc', 'robinhood', 'sepolia', 'base-sepolia', 'tron-nile'] as Network[]
).filter((n) => TRON_ENABLED || (n !== 'tron' && n !== 'tron-nile'));

/*
 * The Tron wallet has left the app. A phone left on Nile's wallet opens on Nile's vault; one left on
 * Tron mainnet's wallet, on the vault network it had behind it.
 */
const storedTron = store.getString(TRON_KEY);
store.delete(TRON_KEY);
const storedRaw = storedTron === 'tron-nile' ? 'tron-nile' : ((walletSetting(KEY) ?? store.getString(KEY)) as Network | undefined);
const storedNetwork = storedRaw && NETWORKS.includes(storedRaw) ? storedRaw : undefined;
if (storedTron && storedNetwork) store.set(KEY, storedNetwork);

/**
 * Once per phone: every testnet switched off in Settings › Network, whatever was set before — they
 * are for testing, not the default view. A phone left on a testnet moves to Ethereum, since the
 * network in front is always listed. Turned on again afterwards, a testnet stays on.
 */
const TESTNETS_OFF_KEY = 'testnets_off_v1';
const testnetsReset = !store.getBoolean(TESTNETS_OFF_KEY);
if (testnetsReset) {
  const shown = readShown();
  for (const n of TESTNETS) shown[n] = false;
  store.set(SHOWN_KEY, JSON.stringify(shown));
  if (storedNetwork && TESTNETS.has(storedNetwork)) store.set(KEY, 'mainnet');
  store.set(TESTNETS_OFF_KEY, true);
}

const keptNetwork = testnetsReset && storedNetwork && TESTNETS.has(storedNetwork) ? undefined : storedNetwork;
/** Only where it was switched on here: a phone left on a testnet by an earlier version opens on its real money. */
const onTestnets = store.getBoolean(ON_TESTNETS_KEY) ?? false;
const shownAtStart = readShown();
/** One switched off since does not come back for having been the last. */
const ofKind = (n: Network | undefined): Network | undefined => (n && NETWORKS.includes(n) && TESTNETS.has(n) === onTestnets && isShown(shownAtStart, n) ? n : undefined);
const firstOfKind = NETWORKS.find((n) => TESTNETS.has(n) === onTestnets && isShown(shownAtStart, n));
const initialNetwork: Network = (onTestnets ? ofKind(walletSetting(TEST_KEY) as Network | undefined) : undefined) ?? ofKind(keptNetwork) ?? firstOfKind ?? (onTestnets ? 'sepolia' : 'mainnet');

/** `shown` with `n` on: the network in front is always one the picker lists. */
const withShown = (shown: Shown, n: Network): Shown => {
  if (isShown(shown, n)) return shown;
  const next = {...shown, [n]: true};
  store.set(SHOWN_KEY, JSON.stringify(next));
  return next;
};

/** The active network (mainnet / base / … / Tron Nile), shared by every screen. */
export const useNetwork = create<NetworkState>((set, get) => ({
  network: initialNetwork,
  // A phone already on a testnet keeps it listed, rather than opening on a network it can't pick.
  shown: withShown(readShown(), initialNetwork),
  setNetwork: (network) => {
    // Never onto a network this build does not offer (Tron, while TRON_ENABLED is off).
    if (!NETWORKS.includes(network)) return;
    const testnet = TESTNETS.has(network);
    store.set(ON_TESTNETS_KEY, testnet);
    setWalletSetting(testnet ? TEST_KEY : KEY, network);
    // Reached another way (a vault on a hidden network): listed again, so the picker shows where you are.
    set({network, shown: withShown(get().shown, network)});
  },
  setShown: (n, on) => {
    // The network in front stays listed; the page doesn't offer turning it off.
    if (!on && n === get().network) return;
    const shown = {...get().shown, [n]: on};
    store.set(SHOWN_KEY, JSON.stringify(shown));
    set({shown});
  },
}));

/** The network of `kind`, the one the app is on, that the wallet in front was last on, if it is still shown; else the first that is. */
export function networkOfWallet(kind: NetworkKind = kindOf(useNetwork.getState().network)): Network {
  const {shown} = useNetwork.getState();
  const its = walletSetting(KEY) ?? store.getString(KEY);
  const own = kind === 'testnets' ? (walletSetting(TEST_KEY) ?? its) : its;
  const those = NETWORKS.filter((n) => kindOf(n) === kind);
  const listed = those.filter((n) => isShown(shown, n));
  return listed.find((n) => n === own) ?? listed[0] ?? those[0];
}

/** The networks the picker lists: those switched on in Settings › Network, of the kind the app is on. */
export const useNetworks = (): Network[] => {
  const shown = useNetwork((s) => s.shown);
  const kind = kindOf(useNetwork((s) => s.network));
  return NETWORKS.filter((n) => kindOf(n) === kind && isShown(shown, n));
};
/** Whether `n` is listed in the picker. */
export const useIsShown = (n: Network): boolean => useNetwork((s) => isShown(s.shown, n));

export const NETWORK_LABEL: Record<Network, string> = {
  mainnet: 'Ethereum',
  base: 'Base',
  sepolia: 'Ethereum Sepolia',
  'base-sepolia': 'Base Sepolia',
  robinhood: 'Robinhood',
  arbitrum: 'Arbitrum',
  bsc: 'BNB Chain',
  tron: 'Tron',
  'tron-nile': 'Tron Nile',
};

/** The network's name for display, translated where the language has its own word for it. */
export function networkLabel(n: Network, t: (key: string) => string): string {
  if (n === 'mainnet') return t('mobile.app.ethereum');
  if (n === 'robinhood') return t('mobile.app.robinhood');
  if (n === 'sepolia') return t('mobile.app.sepolia');
  return NETWORK_LABEL[n];
}
