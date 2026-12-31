import '@/core/wallet-settings-follow';
import {NETWORK_FEATURES, isTronNetwork} from '@/core/chain';
import React, {useEffect} from 'react';
import {ActivityIndicator, Linking, Platform, Pressable, StatusBar, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {NavigationContainer, DarkTheme, DefaultTheme, useFocusEffect, type NavigationProp} from '@react-navigation/native';
import {navigationRef} from '@/core/open-link';
import {codeFromUrl, REFERRAL, setReferralFromLink} from '@/vault/referral';
import {createNativeStackNavigator, type NativeStackNavigationOptions, type NativeStackScreenProps} from '@react-navigation/native-stack';
import {VaultOnly} from '@/components/VaultOnly';
import {useWallet} from '@/wallet/store';
import {HomeWallets} from '@/components/HomeWallets';
import {useWalletMode} from '@/core/account-mode';
import type {RouteProp} from '@react-navigation/native';
import {EarnTitle} from '@/components/EarnBar';
import {EarnWallet, PageWallet, SendWallet} from '@/components/PageWallet';
import {CHROME_SCALE} from '@/core/text-scale';
import {useHomeView} from '@/core/home-view';
import {ActivityButton} from '@/components/ActivityButton';
import {SearchButton} from '@/components/SearchBar';
import {FrontNetwork} from '@/components/FrontNetwork';
import {DrawerFrame, drawerOnBack, drawerOut, openAccounts, useBackToDrawer} from '@/components/AccountDrawer';
import {OwnBar} from '@/components/header-inset';
import {CloseButton, PopupHeader, useOver} from '@/components/Popup';
import {SideSwipe} from '@/components/SideSwipe';
import {NetworkSwitcher} from '@/components/NetworkSwitcher';
import {PhraseSwitcher} from '@/components/PhraseAvatar';
import {takeFirstWallet} from '@/core/new-wallet';
import {FeeReserveSync} from '@/components/FeeReserveSync';
import {useVaultAppCheck} from '@/vault/useVaultAppCheck';
import {startFollowingOwner} from '@/vault/follow-owner';
import {useGuardProtocols} from '@/core/guard-catalog';
import {useAutoUpgradePlan} from '@/vault/auto-upgrade';
import {networkLabel, useNetwork} from '@/core/network-store';
import {useShowsAll} from '@/core/network-view';
import type {NodeChain} from '@/core/rpc-store';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {RISK_TITLE} from '@/components/riskFormat';
import {ReceiveHost} from '@/components/ReceiveSheet';
import {ToastHost} from '@/components/Toast';
import {resumePending} from '@/vault/pending';
import {OnboardingScreen} from '@/screens/OnboardingScreen';
import {LockScreen} from '@/screens/LockScreen';
import {OverviewScreen} from '@/screens/OverviewScreen';
import {InSheet, useColors, useIsDark, useSheetColors, useStyles, useSyncInterfaceStyle, type Colors} from '@/theme';
import {useT} from '@/i18n';

/**
 * iOS: the header is translucent and content scrolls under it; each page's ScrollView sets
 * contentInsetAdjustmentBehavior="automatic" so it starts below the header. That prop is iOS-only —
 * on Android a transparent header lets the page draw beneath it — so Android gets an opaque header
 * that takes its own space.
 */
const HEADER_TRANSPARENT = Platform.OS === 'ios';

/**
 * iOS: the tabs' bar is the stack's NATIVE bar, not a JS header inside the tab navigator.
 *
 * With the bar hidden on Main, every push from a tab went from "no bar" to "a bar", so UIKit
 * slid the whole navigation bar in and out with the page — swiping back dragged the back button
 * across the screen with it, where a native app keeps the bar still and fades the chevron. With
 * a bar on both sides of the push, only its contents cross-fade.
 *
 * The items are custom views with the shared iOS 26 glass hidden, so the vault's name and the
 * chain's icon read as they did on the JS header. Android keeps the tab header: its stack header
 * is opaque and does not have this transition.
 */
const MAIN_NATIVE_BAR = Platform.OS === 'ios';
/** The wallet in front, which opens the drawer of them all, and its accounts, or the one Home is of. As wide as leaves the right side its place:
 * any wider and iOS folds that into a ⋯ of its own. Always that wide: iOS centres what is in it as it changes size, and it was seen to jump. */
function HomeTitle() {
  const {width} = useWindowDimensions();
  const {one} = useHomeView(useWalletMode(useNetwork((s) => s.network)));
  return (
    <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, width: width - 184}}>
      <PhraseSwitcher onPress={openAccounts} bare={one} />
      <HomeWallets />
    </View>
  );
}
/** The top right of Home. */
const homeRight = (
  <View style={{flexDirection: 'row', alignItems: 'center'}}>
    <SearchButton />
    <ActivityButton />
  </View>
);
/** Home's bar: the account and its wallets, search and activity. Every network is always on it. */
const homeBar = MAIN_NATIVE_BAR
  ? {
      title: '',
      unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: <HomeTitle />}],
      unstable_headerRightItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: homeRight}],
    }
  : {title: '', headerLeft: () => <HomeTitle />, headerRight: () => homeRight};

function PageTitle({title, big}: {title: string; big?: boolean}) {
  const c = useColors();
  return (
    <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE} style={{color: c.text, fontSize: big ? 21 : 17, fontWeight: big ? '700' : '600'}}>
      {title}
    </Text>
  );
}
/** Trade and Bridge are one page: which of them it shows, where the title of another page is. */
type TradeTabName = 'trade' | 'bridge';
function TradeTabs({at, onTab}: {at: TradeTabName; onTab: (tab: TradeTabName) => void}) {
  const c = useColors();
  const {t} = useT();
  // The one shown is the bigger.
  const word = (tab: TradeTabName, big: boolean) => (
    <Text numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE} style={{color: big ? c.text : c.subtext, fontSize: big ? 21 : 15, fontWeight: big ? '700' : '600'}}>
      {t(tab === 'trade' ? 'mobile.app.trade' : 'mobile.bridge.tab')}
    </Text>
  );
  const row = {flexDirection: 'row', alignItems: 'baseline', gap: 14} as const;
  return (
    <View style={{justifyContent: 'center', height: 40}}>
      {/* Not seen: both at their biggest, so the bar's item is as wide whichever is chosen. */}
      <View style={[row, {opacity: 0}]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {word('trade', true)}
        {word('bridge', true)}
      </View>
      <View accessibilityRole="tablist" style={[row, {position: 'absolute', left: 0}]}>
        {(['trade', 'bridge'] as const).map((tab) => (
          <Pressable key={tab} onPress={() => onTab(tab)} hitSlop={{top: 12, bottom: 12, left: 7, right: 7}} accessibilityRole="tab" accessibilityState={{selected: tab === at}}>
            {word(tab, tab === at)}
          </Pressable>
        ))}
      </View>
    </View>
  );
}
/** Its right side: the wallet, narrower than elsewhere for the two tabs, and on Trade the network where there is no trading. */
function TradeRight({at, all, onAll}: {at: TradeTabName; all?: boolean; onAll: (all: boolean) => void}) {
  const extra = useNoDefi() && at === 'trade';
  return (
    <View style={{flexDirection: 'row', alignItems: 'center'}}>
      {extra ? <NetworkSwitcher stack /> : null}
      {/* What is moved to another network is one account's. */}
      <PageWallet beside={extra ? 308 : 264} all={all} onAll={at === 'trade' ? onAll : undefined} />
    </View>
  );
}
const tradeBar = ({route, navigation}: {route: RouteProp<RootStackParamList, 'AccountTrade'>; navigation: NativeStackScreenProps<RootStackParamList, 'AccountTrade'>['navigation']}) => {
  const at = route.params?.tab ?? 'trade';
  const onTab = (tab: TradeTabName) => navigation.setParams({tab});
  const tabs = <TradeTabs at={at} onTab={onTab} />;
  const right = <TradeRight at={at} all={route.params?.all} onAll={(all) => navigation.setParams({all})} />;
  if (!MAIN_NATIVE_BAR) return {title: '', headerTitle: () => tabs, headerRight: () => right};
  return {
    title: '',
    headerBackVisible: true,
    unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: tabs}],
    unstable_headerRightItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: right}],
  };
};
/** Earn's: at the left the asset it is of, or all; at the right the account, or the wallet for all of its. Both are kept in the route, which the page reads. */
const earnBar = ({route, navigation}: {route: RouteProp<RootStackParamList, 'AccountEarn'>; navigation: NativeStackScreenProps<RootStackParamList, 'AccountEarn'>['navigation']}) => {
  const {asset, all} = route.params ?? {};
  const left = <EarnTitle asset={asset} onAsset={(next) => navigation.setParams({asset: next})} />;
  const right = <EarnWallet all={all} beside={258} onAll={(next) => navigation.setParams({all: next})} />;
  if (!MAIN_NATIVE_BAR) return {title: '', headerTitle: () => left, headerRight: () => right};
  return {
    title: '',
    headerBackVisible: true,
    unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: left}],
    unstable_headerRightItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: right}],
  };
};
/** Send's bar: its title at the left, as Trade's, and at the right the account it is from. */
const sendBar = (title: string): NativeStackNavigationOptions => {
  const right = <SendWallet beside={230} />;
  if (!MAIN_NATIVE_BAR) return {title, headerRight: () => right};
  return {
    title: '',
    headerBackVisible: true,
    unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: <PageTitle title={title} big />}],
    unstable_headerRightItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: right}],
  };
};
/** A position's own page on Earn: at the left, in place of a title, the account it is of, or the wallet for all of its; its calendar at the right is the page's to put there. */
const earnDetailBar = ({route, navigation}: {route: RouteProp<RootStackParamList, 'EarnDetail'>; navigation: NativeStackScreenProps<RootStackParamList, 'EarnDetail'>['navigation']}) => {
  const left = <EarnWallet title all={route.params.all} beside={184} onAll={(next) => navigation.setParams({all: next})} />;
  if (!MAIN_NATIVE_BAR) return {title: '', headerTitle: () => left, fullScreenGestureEnabled: true};
  return {
    title: '',
    headerBackVisible: true,
    fullScreenGestureEnabled: true,
    unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: left}],
  };
};
/** The bar of an asset's own Trade page: the title right after the way back, and at the right the wallet. The network is on the page. */
const pageBar = (title: string, {route, navigation}: {route: RouteProp<RootStackParamList, 'TradePair'>; navigation: NativeStackScreenProps<RootStackParamList, 'TradePair'>['navigation']}) => {
  const element = <PageWallet pair all={route.params?.all} onAll={(all) => navigation.setParams({all})} />;
  // Android's title is there by itself; iOS centres its own, so there it is an item beside the back button.
  if (!MAIN_NATIVE_BAR) return {title, headerRight: () => element};
  return {
    title: '',
    headerBackVisible: true,
    unstable_headerLeftItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element: <PageTitle title={title} />}],
    unstable_headerRightItems: () => [{type: 'custom' as const, hidesSharedBackground: true, element}],
  };
};

/** A pair to open Trade on. Undefined leaves whatever the screen was last showing. */
export type TradeParams = {base?: string; quote?: string; all?: boolean} | undefined;

export type RootStackParamList = {
  /** Home. */
  Main: undefined;
  /** Home › quick actions: Earn, and Trade with Bridge beside it (`tab`), for one wallet of the account, changed at the top ({PageWallet}). */
  /** `asset`: of that one alone, as {assetId} has it; `all`: of all the wallet's accounts together. */
  AccountEarn: {asset?: string; all?: boolean} | undefined;
  /** `all`: Trade's orders are of all the wallet's accounts together. */
  AccountTrade: {tab?: 'trade' | 'bridge'; all?: boolean} | undefined;
  /** The whole app's settings, from the drawer. */
  Settings: undefined;
  /** The settings of the account in front, from the top right of its details (WalletDetailScreen). */
  WalletSettings: undefined;
  /** Send. `anyone`: Payees › Send to anyone, where the address is typed on the page. */
  Payments: {anyone?: boolean} | undefined;
  /** Choose wallet › ⋯ › Hidden wallets: the ones taken off the list, to restore. */
  /**
   * Choose wallet › ⋯: one wallet's details. `index` is its entry on the list; `entry` one not on it
   * yet, with the `name` its row shows. See {WalletDetailScreen}.
   */
  WalletDetail: {kind: 'vault' | 'wallet'; index?: number; entry?: VaultRef; name?: string; from?: string; to?: string};
  /** Wallet details › Source: every wallet of one seed phrase. */
  /** `kind`: which addresses, the smart wallets' or the normal wallets'. */
  PhraseAddresses: {phrase: string; kind: 'vault' | 'wallet'};
  HiddenWallets: {group: string};
  /** Wallet mode's Send (see core/account-mode): `to` prefilled for "To vault", `symbol` the asset. */
  WalletSend: {to?: string; symbol?: string} | undefined;
  /** Overview › Payees: the address book, to pay from (a tap opens Send) and add to. */
  Payees: undefined;
  /** Overview › Bridge: moving an asset to the owner's vault on another network. */
  Bridge: {payeeId?: string} | undefined;
  SelectRecipient: undefined;
  NewRecipient: undefined;
  /** Security › Whitelisted addresses: the address book, to add to and remove from. */
  VaultWhitelist: undefined;
  VaultWhitelistAdd: undefined;
  /** The asset directory as a watch list editor: no prices, a star on every row. */
  Watchlist: undefined;
  /** One Earn position in full: its rate over time, what Auto-Yield does, and both actions. */
  EarnDetail: {
    protocol: string;
    asset: string;
    symbol: string;
    /** The protocol's display name, shown only when DeFi details are on. */
    name: string;
    /** Lending route rather than a staking one — picks the wording throughout. */
    lend: boolean;
    /** Of all the wallet's accounts together (EarnTogetherScreen). */
    all?: boolean;
  };
  /** One Earn position's earnings per UTC day, as a calendar or a list. */
  DailyEarnings: {
    protocol: string;
    asset: string;
    /** Display symbol, for the amounts. */
    symbol: string;
    decimals?: number;
    /** Of all the wallet's accounts together. */
    all?: boolean;
  };
  EarnAction: {
    mode: 'deposit' | 'withdraw';
    protocol?: string;
    asset?: string;
    symbol?: string;
    decimals?: number;
    max?: string;
    /** A withdraw from a position whose asset Auto-Yield / Auto-Supply routes back into it. */
    autoOn?: boolean;
    lend?: boolean;
    /**
     * Lido stETH sent to the vault, with no clone yet (Position.noClone): the withdrawal stakes a
     * little first, in the same transaction, so the vault has a clone to withdraw through.
     */
    firstDeposit?: boolean;
  };
  /**
   * The Trade screen again, PUSHED rather than switched to.
   *
   * Tapping an asset on the Overview is a detour into one pair, not a move to another tab: it
   * arrives with a back button and leaves the tab where the user left it. Same component, so
   * there is one trade screen to maintain and not two.
   *
   * NOT called "Trade". `navigate` resolves a name against the nearest navigator that has it, and
   * the Overview sits inside the tabs, which own a route by that name — so a shared name switched
   * tabs and never reached the stack at all.
   */
  TradePair: TradeParams;
  /** `waiting`: open on what a multisig's owners still have to sign. */
  Transactions: {tab?: 'waiting'} | undefined;
  /** All the wallets of the account in front. */
  AccountActivity: undefined;
  /** Home › the search at its top right: a wallet to open, or an asset to trade. */
  Search: undefined;
  /** Home › Quick actions › Security: Guard on every wallet of the account. */
  AccountSecurity: undefined;
  /**
   * Every order the vault has placed — the Cancelled bucket included.
   *
   * `symbol` is the pair the user came from, which the page opens filtered to: arriving from a
   * CRCL chart into a list led by last week's ETH orders is a page about somebody else's day.
   * Omitted (opened from anywhere with no pair in mind) it starts on everything.
   */
  /** `all`: of all the wallet's accounts together. */
  OrderHistory: {symbol?: string; all?: boolean} | undefined;
  /** One asset in full: what it is, what the vault holds of it, and how it can be traded. */
  AssetDetail: {symbol: string};
  /** The Overview's holdings, as it had them when the pie was tapped. See {DistributionScreen}. */
  Distribution: {vault: string | null; held: {symbol: string; icon?: string; usd: number}[]; total: number};
  /**
   * Distribution › Positions: a position card per holding, for the network (or All networks) chosen
   * at the top right — the choice Distribution was on, shared with it (see {useDistribution}).
   */
  Positions: undefined;
  /**
   * A web page, inside the app. Reached only through {openLink}, never navigated to directly.
   *
   * `title` is what the caller knows the page to be ("Etherscan"); the document's own title
   * replaces it once it loads, and the host stands in until then.
   */
  Browser: {url: string; title?: string};
  /** What relay fees are billed in, and the float the app will not spend below. */
  NetworkFee: undefined;
  /** A wallet's settings › Network fee: every network, each opening its own. */
  NetworkFees: undefined;
  HardwareWallets: undefined;
  /** Temporary: step 1 of Ledger support. */
  LedgerTest: undefined;
  /** Settings › Premium, and every "half the fee with Premium" line. See {PremiumScreen}. */
  Premium: undefined;
  /** Settings › Premium › Referral program: the code, sharing it, and its history. */
  Referral: undefined;
  /** Network fee › Pay from vault / Pay from owner wallet: each way's own settings. */
  NetworkFeeVault: undefined;
  NetworkFeeOwner: undefined;
  /** Network fee › Pay from vault › Advanced settings: the relayer's per-operation and 24-hour caps. */
  NetworkFeeLimits: undefined;
  /** Settings › Network: RPC nodes, and which networks the picker lists. See {NetworkSettingsScreen}. */
  NetworkSettings: undefined;
  /** Settings › Network › RPC nodes: every network, each opening its nodes. See {RpcNodesListScreen}. */
  RpcNodes: undefined;
  /** One network's RPC nodes: which nodes this phone reads it from. See {RpcNetworkScreen}. */
  RpcNetwork: {network: NodeChain};
  AutoYield: undefined;
  /**
   * The allow list. Without a section it is the two summary rows; with one it is that list.
   *
   * The same screen either way, because the lists and the summary read the same vault state — the
   * allowlist mode, what is registered, which write is in flight — and a second screen would have
   * to fetch and track all of it again to show a subset of it.
   */
  VaultAssets: {section?: 'assets' | 'services'} | undefined;
  /**
   * Which asset to trade. A page rather than a sheet — see {SelectAssetScreen}.
   *
   * `slot` says which leg asked, `selected` marks the current one, and `exclude` keeps the other
   * leg off the list so a pair cannot be set to the same asset on both sides.
   */
  /** Which account: asked by {AccountPicker}. */
  ChooseAccount: {menu?: boolean} | undefined;
  SelectAsset: {slot: 'base' | 'quote'; selected?: string; exclude?: string};
  VaultSecurity: undefined;
  GuardLevel: undefined;
  GuardCustom: undefined;
  VaultUpgrade: undefined;
  /** Security › Risk settings, Vault lock, Legacy ETH — each a row on the Security page. */
  /** Pick one risk number: presets, or a custom value. */
  VaultRiskValue: {field: 'timelock' | 'sendDailyAllowance' | 'marketTradeDailyLossAllowance'};
  VaultLock: undefined;
  /** `existing`: opened to import a multisig that exists, with no way to create one. */
  AddSafeVault: {existing?: boolean; into?: string} | undefined;
  /** Choose vault › ⋯ › Hidden wallets: the vaults swiped off the list, to restore. */
  RemovedVaults: {group: string};
  ManageMultisig: {safe: `0x${string}`; payer?: `0x${string}`};
  MakeMultisig: undefined;
  VaultLockAction: {action: 'emergency' | 'unlock' | 'forever'};
  /** Overview › Pending: changes the vault has queued and not applied yet. */
  PendingChanges: undefined;
  /** Security › Ownership: who owns the vault, and transferring it (in a sheet). */
  VaultOwnership: undefined;
  /** Security › Quantum-safe keys: a fresh key after every operation (see wallet/rotation). */
  QuantumSafe: undefined;
  /** For a vault owned by a Safe: what is waiting for the Safe's owners to sign. */
  /** One recovery phrase: reveal and verify it, rename or delete it. Absent `phrase` is the main one. */
  VaultRecoveryPhrase: {phrase?: string} | undefined;
  /** Every seed phrase on the phone, and adding one. `choose`: Users, from the avatar, to put one in front. */
  RecoveryPhrases: undefined;
  /** Add a recovery phrase: a new one (its words, then the check) or one imported. */
  AddRecoveryPhrase: {mode: 'create' | 'import'; toTop?: boolean};
  /** Choose account › ⋯: one account, by its id (core/group-rule). */
  AccountDetail: {id: string};
  /** Every way to get another wallet, from the drawer. */
  AddWallet: undefined;
  /** Those over the drawer ({OverPages}). */
  Over: {screen: 'Settings'} | {screen: 'AddWallet'} | {screen: 'AccountDetail'; params: {id: string}} | {screen: 'ChooseAccount'; params: {menu: true}};
  /** `group`: a new wallet of that seed phrase; `index`: the name and icon of the wallet that entry is. */
  NewWallet: {group?: string; index?: number};
  /** The last step of adding a wallet: the name and picture of the one just made, `id`. `back`: then to the page before, not Home. */
  NameWallet: {id: string; back?: boolean};
  /** The plus › From imported accounts: one the phone has already, for the wallet `into`, else to be a wallet of its own. */
  ImportedAccounts: {into?: string} | undefined;
  /** An address to watch. `into`, here and below: the account it is added to, when it is not one of its own. */
  WatchWallet: {into?: string} | undefined;
  /** Import a private key, and every one imported before. */
  ImportPrivateKey: {into?: string} | undefined;
  /** Show one owner key: a phrase's account (`phrase`, `account`) or an imported key (`imported`). */
  ExportPrivateKey: {address: `0x${string}`; phrase?: string; account?: number; imported?: `0x${string}`};
  VaultAssetManager: undefined;
  VaultSetAssetManager: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

// React Navigation's own surfaces (header, tab bar, transitions) follow the active palette.
function navThemeFor(c: Colors, dark: boolean) {
  const base = dark ? DarkTheme : DefaultTheme;
  return {...base, colors: {...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.border, primary: c.accent}};
}

/**
 * The primary tabs. Detail screens are pushed over these from the root stack.
 *
 * Every screen except the first one is loaded with `getComponent`, so its module is required the
 * first time it is navigated to rather than when the app boots. Importing all fourteen at the top
 * meant the whole app — Trade's order book, the CoW and Uniswap helpers, the payments and
 * scheduling code — was parsed and evaluated before the first frame could be drawn, to render one
 * list of balances.
 */
/**
 * A vault network with no protocol on it has no Earn or Trade: the page says so, for the same
 * reason on both — nothing to offer here.
 */
const useNoDefi = () => {
  const network = useNetwork((s) => s.network);
  return !NETWORK_FEATURES[network].defi;
};

/**
 * A page of a wallet's settings that is of one network, chosen at its top right ({SettingsNetwork}). Begun again on
 * another: nothing picked or read for one is left on the page of the next.
 */
const perNetwork = (load: () => React.ComponentType<any>) => {
  let Screen: React.ComponentType<any> | null = null;
  return function PerNetworkScreen(props: any) {
    const network = useNetwork((s) => s.network);
    Screen ??= load();
    return <Screen key={network} {...props} />;
  };
};
const NetworkFeePage = perNetwork(() => require('@/screens/NetworkFeeScreen').NetworkFeeScreen);
const SecurityPage = perNetwork(() => require('@/screens/SecurityScreen').SecurityScreen);
const UpgradePage = perNetwork(() => require('@/screens/UpgradeScreen').UpgradeScreen);
/** Only from the wallet's settings: opened from an Earn position, another network would leave that page on the wrong one. */
const settingsNetwork = (nav: NavigationProp<RootStackParamList>) => (nav.getState()?.routes.some((r) => r.name === 'WalletSettings') ? () => <NetworkSwitcher stack /> : undefined);

/** A pushed screen that only acts on the vault yet, behind the same notice in wallet mode. */
const vaultOnly = (load: () => React.ComponentType<any>) => {
  let Screen: React.ComponentType<any> | null = null;
  return function VaultOnlyScreen(props: any) {
    Screen ??= load();
    return (
      <VaultOnly>
        <Screen {...props} />
      </VaultOnly>
    );
  };
};
const PaymentsGated = vaultOnly(() => require('@/screens/PaymentsScreen').PaymentsScreen);
const PayeesGated = vaultOnly(() => require('@/screens/SelectRecipientScreen').PayeesScreen);

function EarnTab() {
  // Wallet mode too: the wallet earns in its own name (wallet/earn).
  const noDefi = useNoDefi();
  const network = useNetwork((s) => s.network);
  const tronWallet = isTronNetwork(network);
  const showsAll = useShowsAll();
  // Of every network: whichever is in front, that one having no Earn takes nothing off the others.
  if (showsAll) {
    const {EarnScreen} = require('@/screens/EarnScreen') as typeof import('@/screens/EarnScreen');
    return <EarnScreen />;
  }
  if (noDefi) {
    const {TronUnavailableScreen} = require('@/screens/TronUnavailableScreen');
    return <TronUnavailableScreen feature="earn" />;
  }
  // On Tron, staking TRX earns energy, not yield, so the tab is Energy (screens/TronEnergyScreen),
  // for the wallet and the smart wallet alike.
  if (tronWallet) {
    const {TronEnergyScreen} = require('@/screens/TronEnergyScreen');
    return <TronEnergyScreen />;
  }
  const {EarnScreen} = require('@/screens/EarnScreen');
  return <EarnScreen />;
}

/** The one chosen in the bar; the other is not there, so it asks for no prices. */
function TradeTab({route}: {route: {params?: {tab?: TradeTabName}}}) {
  return route.params?.tab === 'bridge' ? <AccountBridge /> : <AccountTrade />;
}

function AccountTrade() {
  // Wallet mode too: the wallet trades in its own name (wallet/trade).
  const noDefi = useNoDefi();
  if (noDefi) {
    const {TronUnavailableScreen} = require('@/screens/TronUnavailableScreen');
    return <TronUnavailableScreen feature="trade" />;
  }
  const {TradeScreen} = require('@/screens/TradeScreen');
  return <TradeScreen />;
}

/** Bridge, begun again for another wallet: what was typed was for the one before. */
function AccountBridge() {
  const wallet = useVaults((s) => walletKeyOf(s.activeIndex, s.vaults));
  const {BridgeScreen} = require('@/screens/BridgeScreen') as typeof import('@/screens/BridgeScreen');
  return <BridgeScreen key={wallet} />;
}

/** Home: every wallet of the account in front, together. The other accounts are in the drawer; Earn, Trade and Bridge are pages of their own, from its quick actions. */
function HomeScreen() {
  const {t} = useT();
  // The vault in front runs a release this app is too old for: ask for the app update first.
  useVaultAppCheck(t);
  // On each network, the wallet in front is the entry of whoever owns it there.
  useEffect(startFollowingOwner, []);
  useFocusEffect(drawerOnBack);
  return (
    <>
      <FrontNetwork />
      <FeeReserveSync />
      <SideSwipe way="out" drag={drawerOut}>
        <View style={{flex: 1}}>
          <OverviewScreen />
        </View>
      </SideSwipe>
    </>
  );
}

const stackOptions = (colors: Colors): NativeStackNavigationOptions => ({
  // Translucent header with the same tinted ground as the tab header, so a pushed page and a
  // tab look alike; the content scrolls under it. Pages set
  // contentInsetAdjustmentBehavior="automatic" so their content starts below the header.
  headerTransparent: HEADER_TRANSPARENT,
  // native-stack treats ANY headerBackground as translucent (content draws under it), so
  // Android gets a plain solid header colour instead.
  ...(HEADER_TRANSPARENT
    ? {headerBackground: () => <View style={[StyleSheet.absoluteFill, {backgroundColor: colors.bg, opacity: 0.92}]} />}
    : {headerStyle: {backgroundColor: colors.bg}}),
  headerTintColor: colors.text,
  headerShadowVisible: false,
  contentStyle: {backgroundColor: colors.bg},
  headerBackButtonDisplayMode: 'minimal',
  headerBackTitle: '',
  // As above: a pushed screen covers the tabs, and the tabs keep measuring underneath it.
  freezeOnBlur: true,
});

/** The first page over the drawer has a ✕ where the others have Back; on iOS, in a sheet, it is at the right, as in the app's other sheets, but for a page with a button of its own there (`two`). */
const closeLeft = (nav: NavigationProp<RootStackParamList>, route: {key: string}, two = false): NativeStackNavigationOptions => {
  const over = nav.getParent();
  if (!over || nav.getState()?.routes[0]?.key !== route.key) return {};
  if (Platform.OS === 'ios' && two) return {headerBackVisible: false, headerLeft: () => <CloseButton bare onPress={() => over.goBack()} />};
  if (Platform.OS === 'ios') return {headerBackVisible: false, unstable_headerRightItems: () => [{type: 'custom', hidesSharedBackground: true, element: <CloseButton bare onPress={() => over.goBack()} />}]};
  return {headerBackVisible: false, headerLeft: () => <CloseButton onPress={() => over.goBack()} />};
};

/** Every page but Home. In the app's own stack, and again in the one over the drawer ({OverPages}): what a page there opens is pushed there. */
const pages = (t: ReturnType<typeof useT>['t']) => (
  <>
    <Stack.Screen name="AccountEarn" component={EarnTab} options={earnBar} />
    <Stack.Screen name="AccountTrade" component={TradeTab} options={tradeBar} />
    <Stack.Screen name="Settings" getComponent={() => require('@/screens/SettingsScreen').SettingsScreen} options={({navigation, route}) => ({title: t('vault.settings'), ...closeLeft(navigation, route)})} />
    <Stack.Screen name="AddWallet" getComponent={() => require('@/screens/AddWalletScreen').AddWalletScreen} options={({navigation, route}) => ({title: t('mobile.account.add_account'), ...closeLeft(navigation, route)})} />
    <Stack.Screen name="WalletSettings" getComponent={() => require('@/screens/WalletSettingsScreen').WalletSettingsScreen} options={{title: t('vault.settings')}} />
    <Stack.Screen name="WalletSend" getComponent={() => require('@/screens/WalletSendScreen').WalletSendScreen} options={{title: t('vault.send')}} />
    <Stack.Screen
      name="Payments"
      component={PaymentsGated}
      // Its own name for each way in: to a chosen payee, or to any address typed here.
      options={({route}) => ({title: t(route.params?.anyone ? 'mobile.payments.send_anyone' : 'mobile.payments.send_to_payee')})}
    />
    <Stack.Screen
      name="Payees"
      component={PayeesGated}
      options={sendBar(t('vault.send'))}
    />
    {/* Pushed from the Overview's Bridge action; it was a tab of its own. */}
    <Stack.Screen name="Bridge" getComponent={() => require('@/screens/BridgeScreen').BridgeScreen} options={{title: t('mobile.bridge.tab')}} />
    <Stack.Screen
      name="SelectRecipient"
      getComponent={() => require('@/screens/SelectRecipientScreen').SelectRecipientScreen}
      options={{title: t('mobile.payments.select_recipient')}}
    />
    <Stack.Screen
      name="NewRecipient"
      getComponent={() => require('@/screens/NewRecipientScreen').NewRecipientScreen}
      options={{title: t('mobile.payments.new_recipient')}}
    />
    <Stack.Screen
      name="VaultWhitelist"
      getComponent={() => require('@/screens/SelectRecipientScreen').WhitelistScreen}
      options={{title: t('mobile.settings.whitelisted_addresses')}}
    />
    <Stack.Screen
      name="VaultWhitelistAdd"
      getComponent={() => require('@/screens/NewRecipientScreen').AddWhitelistedScreen}
      options={{title: t('mobile.settings.add_whitelisted')}}
    />
    <Stack.Screen
      name="Watchlist"
      getComponent={() => require('@/screens/TradeScreen').TradeScreen}
      options={{title: t('mobile.home.watch_list'), fullScreenGestureEnabled: true}}
    />
    <Stack.Screen
      name="EarnDetail"
      getComponent={() => require('@/screens/EarnDetailScreen').EarnDetailScreen}
      options={earnDetailBar}
    />
    <Stack.Screen
      name="DailyEarnings"
      getComponent={() => require('@/screens/DailyEarningsScreen').DailyEarningsScreen}
      options={{title: t('mobile.earn.daily_title'), fullScreenGestureEnabled: true}}
    />
    {/* Presented like the order sheet on the pair screen: a page sheet that comes up to just
        under the status bar. A short detent squeezed the amount form against its own confirm
        button; this is one number and a button, but it is still a form. */}
    {/**
      * The order sheet's own shape, not a native `formSheet`.
      *
      * A form sheet looked right and behaved wrong: it brings a navigation bar this form has no
      * use for, it centres short content instead of starting it at the top, and a TextInput
      * inside one would not raise the keyboard at all. The trade order sheet has none of those
      * problems because it is a transparent modal that draws its own card — so this is that,
      * and the screen itself draws the card. See {EarnActionScreen}.
      *
      * `animation: 'none'`, deliberately: the CARD animates, not the screen. The screen is a
      * transparent layer with a backdrop on it, and sliding that produces a second motion over
      * the sheet's own — and a backdrop that slides in from below instead of fading. The sheet
      * rises, follows a drag and slides out under {useSheetAnim}, as the order sheet's does.
      */}
    <Stack.Screen
      name="EarnAction"
      getComponent={() => require('@/screens/EarnActionScreen').EarnActionScreen}
      options={{
        headerShown: false,
        presentation: 'transparentModal',
        animation: 'none',
        /**
         * Transparent means transparent, which it is not by default.
         *
         * A native-stack screen paints the theme's own background, so the route came up as an
         * opaque sheet of #000 in dark mode with the sheet's backdrop on top of it: the page
         * behind was not dimmed, it was covered. The backdrop is the only thing that should be
         * darkening anything here — see {FormSheet}.
         */
        contentStyle: {backgroundColor: 'transparent'},
      }}
    />

    {/* The tab's own screen, pushed. The pair is named at the top of the page itself, so the
        header does not repeat it. */}
    <Stack.Screen
      name="TradePair"
      getComponent={() => require('@/screens/TradeScreen').TradeScreen}
      // The star lives on the page, not in the nav bar: iOS 26 draws a glass capsule behind
      // every custom bar button item, and nothing in react-native-screens turns it off.
      //
      // Swipe back from anywhere, not just the left edge. The page is a column — chart, orders,
      // buttons — with nothing that pans sideways, so the whole width can belong to the back
      // gesture. The directory this page opens FROM keeps the edge-only default, because its
      // categories swipe horizontally and would fight it.
      options={(at) => ({fullScreenGestureEnabled: true, ...pageBar(t('mobile.app.trade'), at)})}
    />
    <Stack.Screen name="AccountSecurity" getComponent={() => require('@/screens/AccountSecurityScreen').AccountSecurityScreen} options={{title: t('mobile.app.security')}} />
    <Stack.Screen name="Search" getComponent={() => require('@/screens/SearchScreen').SearchScreen} options={{headerShown: false, animation: 'fade'}} />
    <Stack.Screen name="AccountActivity" getComponent={() => require('@/screens/AccountActivityScreen').AccountActivityScreen} options={{title: t('mobile.widgets.activity')}} />
    <Stack.Screen name="Transactions" getComponent={() => require('@/screens/TransactionsScreen').TransactionsScreen} options={{title: t('mobile.app.transactions')}} />
    {/* No title here: the screen sets its own from the page, and a placeholder would flash
        first. See {BrowserScreen}. */}
    <Stack.Screen name="Browser" getComponent={() => require('@/screens/BrowserScreen').BrowserScreen} options={{title: ''}} />
    <Stack.Screen
      name="OrderHistory"
      getComponent={() => require('@/screens/OrderHistoryScreen').OrderHistoryScreen}
      options={{title: t('mobile.trade.order_history'), fullScreenGestureEnabled: true}}
    />
    <Stack.Screen
      name="Distribution"
      getComponent={() => require('@/screens/DistributionScreen').DistributionScreen}
      options={{title: t('mobile.trade.distribution'), fullScreenGestureEnabled: true}}
    />
    <Stack.Screen
      name="Positions"
      getComponent={() => require('@/screens/PositionsScreen').PositionsScreen}
      options={{title: t('vault.positions'), fullScreenGestureEnabled: true}}
    />
    <Stack.Screen
      name="AssetDetail"
      getComponent={() => require('@/screens/AssetDetailScreen').AssetDetailScreen}
      options={{title: t('mobile.trade.asset_details'), fullScreenGestureEnabled: true}}
    />
    <Stack.Screen
      name="NetworkSettings"
      getComponent={() => require('@/screens/NetworkSettingsScreen').NetworkSettingsScreen}
      options={{title: t('mobile.settings.network')}}
    />
    <Stack.Screen
      name="RpcNodes"
      getComponent={() => require('@/screens/RpcNodesScreen').RpcNodesListScreen}
      options={{title: t('mobile.rpc.title')}}
    />
    {/* Titled by its network: the list it is opened from is of networks. */}
    <Stack.Screen
      name="RpcNetwork"
      getComponent={() => require('@/screens/RpcNodesScreen').RpcNetworkScreen}
      options={({route}) => ({title: t('mobile.rpc.of_network', {network: networkLabel(route.params.network, t)})})}
    />
    <Stack.Screen name="Premium" getComponent={() => require('@/screens/PremiumScreen').PremiumScreen} options={{title: t('mobile.premium.title')}} />
    <Stack.Screen name="Referral" getComponent={() => require('@/screens/ReferralScreen').ReferralScreen} options={{title: t('mobile.premium.ref_title')}} />
    <Stack.Screen name="HardwareWallets" getComponent={() => require('@/screens/HardwareWalletsScreen').HardwareWalletsScreen} options={{title: t('mobile.hardware.title')}} />
    <Stack.Screen name="LedgerTest" getComponent={() => require('@/screens/LedgerTestScreen').LedgerTestScreen} options={{title: 'Ledger test'}} />
    <Stack.Screen
      name="NetworkFees"
      getComponent={() => require('@/screens/NetworkFeesScreen').NetworkFeesScreen}
      options={{title: t('mobile.settings.network_fee')}}
    />
    <Stack.Screen
      name="NetworkFee"
      component={NetworkFeePage}
      options={{title: t('mobile.settings.network_fee')}}
    />
    <Stack.Screen
      name="NetworkFeeVault"
      getComponent={() => require('@/screens/NetworkFeeScreen').NetworkFeeVaultScreen}
      options={{title: t('mobile.fees.payer_vault')}}
    />
    <Stack.Screen
      name="NetworkFeeOwner"
      getComponent={() => require('@/screens/NetworkFeeScreen').NetworkFeeOwnerScreen}
      options={{title: t('mobile.fees.payer_owner')}}
    />
    <Stack.Screen
      name="NetworkFeeLimits"
      getComponent={() => require('@/screens/NetworkFeeLimitsScreen').NetworkFeeLimitsScreen}
      options={{title: t('mobile.fees.advanced')}}
    />
    <Stack.Screen name="AutoYield" getComponent={() => require('@/screens/AutoYieldScreen').AutoYieldScreen} options={{title: t('mobile.app.auto_yield'), presentation: 'modal'}} />
    <Stack.Screen
      name="VaultAssets"
      getComponent={() => require('@/screens/ManageScreen').ManageScreen}
      options={({route}) => ({
        title:
          route.params?.section === 'assets'
            ? t('mobile.vault.allowlist_assets')
            : route.params?.section === 'services'
              ? t('mobile.vault.allowlist_protocols')
              : t('mobile.settings.allow_list'),
      })}
    />
    <Stack.Screen name="ChooseAccount" getComponent={() => require('@/screens/ChooseAccountScreen').ChooseAccountScreen} options={({navigation, route}) => ({title: t('mobile.account.choose_wallet'), ...closeLeft(navigation, route, true)})} />
    <Stack.Screen
      name="SelectAsset"
      getComponent={() => require('@/screens/SelectAssetScreen').SelectAssetScreen}
      options={{title: t('vault.select_asset')}}
    />
    <Stack.Screen name="GuardLevel" getComponent={() => require('@/screens/GuardLevelScreen').GuardLevelScreen} options={{title: t('mobile.vault.guard_level')}} />
    <Stack.Screen name="GuardCustom" getComponent={() => require('@/screens/GuardCustomScreen').GuardCustomScreen} options={{title: t('mobile.vault.guard_level_custom')}} />
    <Stack.Screen name="VaultSecurity" component={SecurityPage} options={({navigation}) => ({title: t('mobile.app.security'), headerRight: settingsNetwork(navigation)})} />
    <Stack.Screen name="VaultUpgrade" component={UpgradePage} options={({navigation}) => ({title: t('mobile.settings.contract_upgrade'), headerRight: settingsNetwork(navigation)})} />
    <Stack.Screen
      name="VaultRiskValue"
      getComponent={() => require('@/screens/RiskValueScreen').RiskValueScreen}
      options={({route}) => ({title: t(RISK_TITLE[route.params.field])})}
    />
    <Stack.Screen name="PhraseAddresses" getComponent={() => require('@/screens/PhraseAddressesScreen').PhraseAddressesScreen} options={{title: t('mobile.walletdetail.addresses')}} />
    <Stack.Screen name="NewWallet" getComponent={() => require('@/screens/NewWalletScreen').NewWalletScreen} options={({route}) => ({title: t(route.params.index == null ? 'mobile.account.add_wallet' : 'mobile.walleticon.edit')})} />
    <Stack.Screen name="AccountDetail" getComponent={() => require('@/screens/AccountDetailScreen').AccountDetailScreen} options={({navigation, route}) => ({title: t('mobile.phrases.details'), ...closeLeft(navigation, route, true)})} />
    <Stack.Screen name="WalletDetail" getComponent={() => require('@/screens/WalletDetailScreen').WalletDetailScreen} options={{title: t('mobile.walletdetail.title')}} />
    <Stack.Screen name="HiddenWallets" getComponent={() => require('@/screens/HiddenWalletsScreen').HiddenWalletsScreen} options={{title: t('mobile.vaults.hidden_wallets')}} />
    <Stack.Screen name="NameWallet" getComponent={() => require('@/screens/NameWalletScreen').NameWalletScreen} options={{title: t('mobile.phrases.name_title')}} />
    <Stack.Screen name="ImportedAccounts" getComponent={() => require('@/screens/ImportedAccountsScreen').ImportedAccountsScreen} options={{title: t('mobile.walleticon.from_imported')}} />
    <Stack.Screen name="WatchWallet" getComponent={() => require('@/screens/WatchWalletScreen').WatchWalletScreen} options={{title: t('mobile.watch.title')}} />
    <Stack.Screen name="AddSafeVault" getComponent={() => require('@/screens/AddSafeVaultScreen').AddSafeVaultScreen} options={({route}) => ({title: t(route.params?.existing ? 'mobile.safemode.import' : 'mobile.safe.add_safe_title')})} />
    <Stack.Screen name="RemovedVaults" getComponent={() => require('@/screens/RemovedVaultsScreen').RemovedVaultsScreen} options={{title: t('mobile.vaults.hidden_wallets')}} />
    <Stack.Screen name="MakeMultisig" getComponent={() => require('@/screens/MakeMultisigScreen').MakeMultisigScreen} options={{title: t('mobile.multisigsetup.title')}} />
    <Stack.Screen name="ManageMultisig" getComponent={() => require('@/screens/ManageMultisigScreen').ManageMultisigScreen} options={{title: t('mobile.safemode.owners_row')}} />
    <Stack.Screen name="VaultLock" getComponent={() => require('@/screens/VaultLockScreen').VaultLockScreen} options={{title: t('mobile.vault.vault_lock')}} />
    <Stack.Screen
      name="VaultLockAction"
      getComponent={() => require('@/screens/VaultLockActionScreen').VaultLockActionScreen}
      options={({route}) => ({
        title: t(
          route.params.action === 'unlock'
            ? 'mobile.vault.unlock'
            : route.params.action === 'forever'
              ? 'mobile.vault.forever_lock'
              : 'mobile.vault.emergency_lock',
        ),
      })}
    />
    <Stack.Screen name="PendingChanges" getComponent={() => require('@/screens/PendingChangesScreen').PendingChangesScreen} options={{title: t('mobile.vault.guard_level')}} />
    <Stack.Screen name="VaultOwnership" getComponent={() => require('@/screens/OwnershipScreen').OwnershipScreen} options={{title: t('mobile.vault.ownership')}} />
    <Stack.Screen name="QuantumSafe" getComponent={() => require('@/screens/QuantumSafeScreen').QuantumSafeScreen} options={{title: t('mobile.quantum.title')}} />
    <Stack.Screen name="VaultAssetManager" getComponent={() => require('@/screens/AssetManagerScreen').AssetManagerScreen} options={{title: t('mobile.vault.delegation')}} />
    <Stack.Screen
      name="VaultSetAssetManager"
      getComponent={() => require('@/screens/SetAssetManagerScreen').SetAssetManagerScreen}
      options={{title: t('mobile.vault.set_asset_manager')}}
    />
    <Stack.Screen name="VaultRecoveryPhrase" getComponent={() => require('@/screens/RecoveryPhraseScreen').RecoveryPhraseScreen} options={{title: t('mobile.settings.recovery_phrase')}} />
    <Stack.Screen name="RecoveryPhrases" getComponent={() => require('@/screens/RecoveryPhrasesScreen').RecoveryPhrasesScreen} options={{title: t('mobile.phrases.title')}} />
    <Stack.Screen name="AddRecoveryPhrase" getComponent={() => require('@/screens/AddRecoveryPhraseScreen').AddRecoveryPhraseScreen} options={{title: t('mobile.phrases.add_title')}} />
    <Stack.Screen name="ExportPrivateKey" getComponent={() => require('@/screens/ExportPrivateKeyScreen').ExportPrivateKeyScreen} options={{title: t('mobile.phrases.show_key')}} />
    <Stack.Screen name="ImportPrivateKey" getComponent={() => require('@/screens/ImportPrivateKeyScreen').ImportPrivateKeyScreen} options={{title: t('mobile.phrases.import_key')}} />
  </>
);

/** They are a sheet on iOS, the system's own: pulled down from the top of its list to close. The pages it leads to are pushed in it. */
const SHEET = Platform.OS === 'ios';
/** iOS: their bar is drawn by the page, see {PopupHeader}. */
const OWN_BAR: NativeStackNavigationOptions = {header: (p) => <PopupHeader {...p} />, headerTransparent: false, headerBackground: undefined};

/**
 * What the drawer opens over itself, up from the bottom: a wallet's details, which of its accounts, Settings, or adding one. A stack of its own, so the pages
 * they lead to are pushed as ever, and closing it shows the drawer as it was left. {toHome} takes it all away at once.
 */
function OverPages({route, navigation}: NativeStackScreenProps<RootStackParamList, 'Over'>) {
  const {t} = useT();
  const onPage = useColors();
  const inSheet = useSheetColors();
  const colors = SHEET ? inSheet : onPage;
  // Words or a key half typed are not to go with a pull at the sheet: from those pages, only Back.
  const typing = SHEET && route.params.screen !== 'Settings';
  useBackToDrawer(Platform.OS === 'android');
  useEffect(() => {
    useOver.setState({on: true});
    return () => useOver.setState({on: false});
  }, []);
  return (
    <GestureHandlerRootView style={{flex: 1}} onLayout={(e) => useOver.setState({height: e.nativeEvent.layout.height})}>
      <OwnBar.Provider value={Platform.OS === 'ios'}>
        <InSheet.Provider value={SHEET}>
          <Stack.Navigator screenOptions={{...stackOptions(colors), ...(Platform.OS === 'ios' ? OWN_BAR : {})}} screenListeners={typing ? {state: (e) => navigation.setOptions({gestureEnabled: e.data.state.routes.length === 1})} : undefined}>
            {pages(t)}
          </Stack.Navigator>
        </InSheet.Provider>
      </OwnBar.Provider>
      {Platform.OS === 'ios' ? <Hosts /> : null}
    </GestureHandlerRootView>
  );
}

/** Over every page: an address as a QR code, and the toasts. */
function Hosts() {
  return (
    <>
      <ReceiveHost />
      {/* Action confirmations land here, never in a dialog. */}
      <ToastHost />
    </>
  );
}

export default function App() {
  const colors = useColors();
  const dark = useIsDark();
  const over = useOver((x) => x.on);
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <Root />
      {over && Platform.OS === 'ios' ? null : <Hosts />}
    </SafeAreaProvider>
  );
}

/** Session gate: splash while resolving → Onboarding (no wallet) → Lock → the vault tabs. */
function Root() {
  useSyncInterfaceStyle();
  const {t} = useT();
  const colors = useColors();
  const dark = useIsDark();
  const styles = useStyles(makeStyles);
  const navTheme = React.useMemo(() => navThemeFor(colors, dark), [colors, dark]);
  const status = useWallet((s) => s.status);
  const init = useWallet((s) => s.init);
  const network = useNetwork((s) => s.network);
  /**
   * The guard's protocol catalog, read before anything needs it.
   *
   * Every relayed write resolves its adapter through a plain function, which cannot wait on a
   * hook — so the read has to be in flight by the time the first trade or deposit is signed.
   * Here, and on every network change, which is the only other moment the answer changes.
   */
  useGuardProtocols(network);
  // The vault's due upgrades, read at opening so no write has to ask for them. See vault/auto-upgrade.
  useAutoUpgradePlan(network);

  useEffect(() => {
    init();
    // Pick up anything still in flight from a previous run: a relayed transaction outlives the app.
    resumePending();
  }, [init]);

  // A referral link (bitty.io/r/CODE) that opened the app, at launch or while running: its code is
  // only kept on the phone for the activation (vault/referral), nothing is opened. The first link's
  // code stays for good: a later link with another code changes nothing.
  useEffect(() => {
    const take = (url: string | null) => {
      const code = url ? codeFromUrl(url) : null;
      if (code && REFERRAL) setReferralFromLink(code);
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []);

  if (status === 'unknown') {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (status === 'no-wallet') return <OnboardingScreen />;
  if (status === 'locked') return <LockScreen />;

  return (
    <DrawerFrame>
    <NavigationContainer
      theme={navTheme}
      ref={navigationRef}
      onReady={() => {
        const id = takeFirstWallet();
        if (id) navigationRef.navigate('NameWallet', {id});
      }}>
      <Stack.Navigator
        screenOptions={stackOptions(colors)}>
        <Stack.Screen name="Main" component={HomeScreen} options={homeBar} />
        {pages(t)}
        {/* iOS shows it over the whole app, the drawer too, which is still out under it. Android draws it beside the drawer (useBackToDrawer). */}
        <Stack.Screen
          name="Over"
          component={OverPages}
          options={{headerShown: false, ...(SHEET ? {presentation: 'modal', animation: 'slide_from_bottom'} : {animation: 'none'})}}
        />
      </Stack.Navigator>
    </NavigationContainer>
    </DrawerFrame>
  );
}

const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    splash: {flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center'},
  });
