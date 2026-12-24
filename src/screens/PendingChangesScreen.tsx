import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {CategoryTabs} from '@/components/ui';
import {PendingRow} from '@/components/PendingRow';
import {ProgressRing} from '@/components/ProgressRing';
import {QuantumInfoButton, QuantumKeys} from '@/components/QuantumHandover';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {getRiskConfig, updateRiskSettings, type PendingChange, type SecurityHistoryItem} from '@/vault/risk';
import {useGuards, type GuardSource, type NetworkGuard} from '@/vault/all-guards';
import {accountOn, readAddressOn} from '@/core/account-mode';
import {actOn, useMainNetworks, useShowsAll} from '@/core/network-view';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {getStableCoinAsGasConfig, setStableCoinAsGasCoins} from '@/vault/stableCoinAsGas';
import {removeWhitelisted, type PayeeChain} from '@/vault/payments';
import {asShown} from '@/core/format';
import {displayAddress} from '@/core/address';
import {cancelPendingAssetManager, getAssetManager} from '@/vault/delegate';
import {cancelOwnershipTransfer} from '@/vault/ownership';
import {useWatchedNetworks} from '@/vault/watch-only';
import {useVaultWrite} from '@/components/useVaultWrite';
import {OptionRow, SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {RISK_TITLE, fmtRiskValue} from '@/components/riskFormat';
import {guardLevelOf, guardShieldOf} from '@/core/new-vault-defaults';
import {GuardShield} from '@/components/GuardShield';
import {PERM_ROWS} from '@/components/useAssetManagerRow';
import {Sheet} from '@/components/Sheet';
import {InfoIcon} from '@/components/TradeMenu';
import {Button} from '@/components/Button';
import Svg, {Circle, Path} from 'react-native-svg';
import {keyPathOf} from '@/wallet/rotation-store';
import {networkLabel, useNetwork} from '@/core/network-store';
import {useActiveVaultAddress} from '@/core/active-vault';
import {recipientName, useRecipientNames} from '@/core/recipient-names';
import {CHAIN_ID, type Network} from '@/core/chain';
import type {Address} from 'viem';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

type T = ReturnType<typeof useT>['t'];

/**
 * A pending item's title. An address-book entry carries the name given on this device after it —
 * "New whitelisted: Alice" — and the plain title where it has none.
 */
export function pendingTitle(p: PendingChange, t: T, nameOf?: (address: string) => string | undefined): string {
  switch (p.kind) {
    case 'timelock':
    case 'sendDailyAllowance':
    case 'marketTradeDailyLossAllowance':
      return t(RISK_TITLE[p.kind]);
    case 'gasBudgetDaily':
      return t('mobile.vault.pending_gas_budget');
    case 'maxFeePerOp':
      return t('mobile.vault.pending_max_fee');
    case 'newOwner':
      // One of this phrase's one-time keys: quantum-safe keys handing the vault on, not someone else.
      return t(keyPathOf(p.address) ? 'mobile.quantum.pending_title' : 'mobile.vault.pending_new_owner');
    case 'newAssetManager':
      return t('mobile.vault.pending_new_asset_manager');
    case 'whitelistAdd':
    case 'whitelistRemove': {
      const title = t(p.kind === 'whitelistAdd' ? 'mobile.vault.pending_whitelist_add' : 'mobile.vault.pending_whitelist_remove');
      const name = nameOf?.(p.address);
      return name ? t('mobile.vault.pending_named', {title, name}) : title;
    }
  }
}

/**
 * The extra a pending item's row draws, where its title and value cannot say what it is: today only
 * a handover to one of this phrase's one-time keys, which the user did not ask for in so many words
 * — quantum-safe keys queued it with their last operation. The row shows the two keys and what is
 * public about each, with an ⓘ for why (see components/QuantumHandover).
 */
export function pendingExtras(p: PendingChange): {titleRight?: React.ReactNode; detail?: React.ReactNode} {
  if (p.kind !== 'newOwner' || !keyPathOf(p.address)) return {};
  return {titleRight: <QuantumInfoButton />, detail: <QuantumKeys to={p.address} />};
}

/** The name an address-book entry goes by on this device, as the book shows it. */
export function useEntryLabel(network: Network) {
  const names = useRecipientNames((s) => s.names);
  return (address: string) => recipientName(names, network, address);
}

/** A moment in the history, to the minute: a timelock can be under a day, so the date alone is not enough. */
function when(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
}

/**
 * A pending item's value: for a limit, what it is now → what it changes to ("2 days → 1 day"), or just
 * the new value when the current one could not be read (and in the history, which records only that);
 * otherwise the address it is about.
 */
export function pendingValue(p: PendingChange, t: T): string {
  switch (p.kind) {
    case 'timelock':
    case 'sendDailyAllowance':
    case 'marketTradeDailyLossAllowance': {
      const kind = p.kind;
      const fmt = (v: bigint) => fmtRiskValue(kind, v, t);
      return p.from === undefined ? fmt(p.value) : `${fmt(p.from)} → ${fmt(p.value)}`;
    }
    case 'gasBudgetDaily':
    case 'maxFeePerOp': {
      // Whole dollars, as the contract stores them.
      const fmt = (v: bigint) => `$${Number(v).toLocaleString()}`;
      return p.from === undefined ? fmt(p.value) : `${fmt(p.from)} → ${fmt(p.value)}`;
    }
    case 'whitelistAdd':
    case 'whitelistRemove':
      return payeeShown(p.address, p.chain);
    default:
      // The network in front's own form: T… on Tron.
      return asShown(p.address);
  }
}

/**
 * A payee's address as the network it is paid on writes it: one here (or of unknown chain) as this
 * network does, T… on Tron; one for another network as that one does; one for every EVM network as 0x….
 */
export function payeeShown(address: string, chain?: PayeeChain): string {
  if (chain === 'evm') return address;
  if (typeof chain === 'number') {
    const n = (Object.keys(CHAIN_ID) as Network[]).find((k) => CHAIN_ID[k] === chain);
    return n ? displayAddress(n, address) : address;
  }
  return asShown(address);
}

/** One history of every network's, newest first: see its two uses for undefined and null. */
function together<T extends object>(
  guards: (GuardSource & NetworkGuard)[],
  of: (g: NetworkGuard) => T[] | null | undefined,
  at: (x: T) => number,
): (T & {network: Network})[] | null | undefined {
  const rows = guards.flatMap((g) => (of(g) ?? []).map((x) => ({...x, network: g.network}))).sort((a, b) => at(b) - at(a));
  if (rows.length) return rows;
  if (guards.some((g) => of(g) === undefined)) return undefined;
  return guards.some((g) => of(g) === null) ? null : [];
}

/** The history's icons, the pending row's ring size. */
const DONE_RING = 56;

const HISTORY_TABS = ['delays', 'strengthen'] as const;
type HistoryTab = (typeof HISTORY_TABS)[number];

/** A strengthening's title: the number made stricter, the lock raised, or "Cancelled: <what was waiting>". */
function strengthenTitle(s: SecurityHistoryItem, t: T, nameOf: (address: string) => string | undefined): string {
  if (s.kind === 'lock') return t(s.level >= 2 ? 'mobile.vault.forever_lock' : 'mobile.vault.emergency_lock');
  if (s.kind === 'cancel') return t('mobile.vault.history_cancelled', {title: pendingTitle(s.change, t, nameOf)});
  return t(RISK_TITLE[s.kind]);
}

/** Its value: "from → to" for a number, what was waiting for a cancel, nothing for a lock. */
function strengthenValue(s: SecurityHistoryItem, t: T): string {
  if (s.kind === 'lock') return '';
  if (s.kind === 'cancel') return pendingValue(s.change, t);
  return pendingValue({kind: s.kind, from: s.from, value: s.value, at: BigInt(s.at)}, t);
}

/**
 * Overview › Pending — everything the vault has been told to do and has not done yet: a loosened
 * risk number, a handover, an asset-manager grant, an address-book entry maturing or leaving. Each
 * counts down to the second to when it takes effect, because that is the owner's window to lock the
 * vault if they did not ask for it — which "No, it wasn't me" under the list goes straight to.
 *
 * One clock for the page, ticking only while it is in view. When an item comes due the list is read
 * again, so a change that has taken effect leaves it; at most every few seconds, since the chain's
 * clock can trail the phone's and the item may still read as pending for a block or two.
 */
export function PendingChangesScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const front = useNetwork((s) => s.network);
  const frontVault = useActiveVaultAddress(front);
  const names = useRecipientNames((s) => s.names);
  // Every network when the Overview is of every network, by the same choice (core/network-view).
  const showsAll = useShowsAll();
  const main = useMainNetworks();
  const sources = (showsAll ? main : [front]).flatMap((network) => {
    const address = showsAll ? readAddressOn(network) : frontVault;
    return address ? [{network, address}] : [];
  });
  const {guards, load} = useGuards(sources);
  const several = guards.length > 1;
  const watched = useWatchedNetworks(guards.map((g) => g.network));
  /** Whether this phone acts for the wallet there: one it only watches is shown and not touched. */
  const mine = (g: GuardSource) => !showsAll || accountOn(g.network).address?.toLowerCase() === g.address.toLowerCase();
  // What already went through, and what made it stricter: every network's together, newest first.
  // Undefined while a first read is out and there is nothing to show, null when none could be read.
  const history = useMemo(() => together(guards, (g) => g.delays, (x) => x.effectiveAt), [guards]);
  const strengthened = useMemo(() => together(guards, (g) => g.strengthened, (x) => x.at), [guards]);
  const [tab, setTab] = useState<HistoryTab>('delays');
  // The pager under the tabs, as AssetCategoryList's: its width, each page's height, and how far it has scrolled.
  const [pageW, setPageW] = useState(0);
  const [pageH, setPageH] = useState<Partial<Record<HistoryTab, number>>>({});
  const pagerRef = useRef<ScrollView>(null);
  const pagerX = useRef(new Animated.Value(0)).current;
  const pickTab = (k: HistoryTab) => {
    setTab(k);
    pagerRef.current?.scrollTo({x: HISTORY_TABS.indexOf(k) * pageW, animated: true});
  };
  const settleTab = (x: number) => {
    if (pageW <= 0) return;
    const k = HISTORY_TABS[Math.max(0, Math.min(HISTORY_TABS.length - 1, Math.round(x / pageW)))];
    if (k !== tab) setTab(k);
  };
  const heights = HISTORY_TABS.map((k) => pageH[k]);
  const sized = pageW > 0 && heights.every((h) => h != null);
  const tallest = sized ? Math.max(...(heights as number[])) : 0;
  const pagerStyle = sized
    ? {
        height: tallest,
        marginBottom: pagerX.interpolate({
          inputRange: HISTORY_TABS.map((_, i) => i * pageW),
          outputRange: (heights as number[]).map((h) => h - tallest),
          extrapolate: 'clamp' as const,
        }),
      }
    : undefined;
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const lastRead = useRef(0);
  const {busy, ready, run, sheet} = useVaultWrite(() => void read(true));

  const read = useCallback(
    (fresh = false) => {
      lastRead.current = Date.now();
      return load(fresh);
    },
    [load],
  );

  /**
   * What calls an item off. Every kind waiting out the timelock can be, except a payee's removal —
   * the vault can only queue one or start it over, never take it back.
   *
   * A limit (the timelock, the two allowances, the two fee limits) has no cancel of its own on the
   * vault. It needs none: writing back the value IN FORCE is never a loosening, and anything that is
   * not a loosening applies at once and drops whatever was waiting (TimelockLib._apply). So the
   * cancel is that write, with the value read fresh from the vault rather than from this screen.
   * The two fee limits share one setter, so cancelling either cancels both.
   */
  const cancelFor = (p: PendingChange) => {
    if (p.kind === 'whitelistAdd')
      return () => run(`cancel-${p.kind}`, t('mobile.vault.cancel_whitelist_add'), (b) => removeWhitelisted({...b, id: p.id}), p.address);
    if (p.kind === 'newAssetManager')
      return () =>
        run(
          `cancel-${p.kind}`,
          t('mobile.vault.cancel_pending_manager'),
          async (b) => cancelPendingAssetManager({...b, current: await getAssetManager(b.vault, b.network)}),
          p.address,
        );
    // The same call the Ownership page makes: a vault has one handover waiting at most, so there is
    // nothing to name but the vault.
    if (p.kind === 'newOwner')
      return () => run(`cancel-${p.kind}`, t('mobile.vault.cancel_transfer'), (b) => cancelOwnershipTransfer(b), p.address);
    if (p.kind === 'timelock' || p.kind === 'sendDailyAllowance' || p.kind === 'marketTradeDailyLossAllowance') {
      const field = p.kind;
      return () =>
        run(`cancel-${p.kind}`, t('mobile.vault.cancel_change'), async (b) => {
          const r = await getRiskConfig(b.vault, b.network);
          if (!r.read) throw new Error(t('mobile.vault.cancel_change_unread'));
          return updateRiskSettings({...b, changes: {[field]: r[field]}});
        });
    }
    if (p.kind === 'gasBudgetDaily' || p.kind === 'maxFeePerOp')
      return () =>
        run(`cancel-${p.kind}`, t('mobile.vault.cancel_change'), async (b) => {
          const cfg = await getStableCoinAsGasConfig(b.vault, b.network);
          if (!cfg) throw new Error(t('mobile.vault.cancel_change_unread'));
          return setStableCoinAsGasCoins({...b, coins: cfg.stableCoins as Address[], dailyLimit: cfg.dailyLimit, maxFeePerOp: cfg.maxFeePerOp});
        });
    return null;
  };

  /**
   * Cancel puts the change's network in front first: the signer, the vault and the fee coin all follow
   * it. The write is asked for once they have, on the render after.
   */
  const [toCancel, setToCancel] = useState<{network: Network; change: PendingChange} | null>(null);
  const cancel = (network: Network, change: PendingChange) => {
    actOn(network);
    setToCancel({network, change});
  };
  useEffect(() => {
    if (!toCancel || toCancel.network !== front || !ready) return;
    setToCancel(null);
    cancelFor(toCancel.change)?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toCancel, front, ready]);

  const [permsOf, setPermsOf] = useState<number | null>(null);
  /**
   * "No, it wasn't me" opens the two ways to stop what is waiting, each with what it means, and
   * goes straight to the one picked — rather than to the Lock page, where the owner would have to
   * find them. The sheet is a modal, so it is closed first and the push waits for it to go.
   */
  const [notMe, setNotMe] = useState<Network | null>(null);
  const lockNext = useRef<'emergency' | 'forever' | null>(null);
  const lockWith = (action: 'emergency' | 'forever') => {
    const on = notMe;
    lockNext.current = action;
    setNotMe(null);
    // While the sheet slides away; the page is pushed once it has gone.
    if (on) setTimeout(() => actOn(on), 50);
  };
  // Why these wait, behind the ⓘ at the top right rather than as a paragraph over the list.
  const [aboutOpen, setAboutOpen] = useState(false);
  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Pressable onPress={() => setAboutOpen(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('mobile.vault.timelock_page_title')}>
          <InfoIcon color={c.accent} size={22} />
        </Pressable>
      ),
    });
  }, [nav, c, t]);
  const [refreshing, setRefreshing] = useState(false);
  const onPull = () => {
    setRefreshing(true);
    read(true).finally(() => setRefreshing(false));
  };

  useFocusEffect(
    useCallback(() => {
      void read();
      setNow(Math.floor(Date.now() / 1000));
      const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
      return () => clearInterval(id);
    }, [read]),
  );

  // Something came due: read again so it drops out once the chain agrees.
  const anyDue = guards.some((g) => g.pending?.some((p) => Number(p.at) <= now));
  useEffect(() => {
    if (anyDue && Date.now() - lastRead.current > 5_000) void read();
  }, [anyDue, now, read]);

  const waiting = guards.filter((g) => g.pending?.length).sort((a, b) => Number(a.pending![0].at - b.pending![0].at));
  // Never "nothing is waiting" on a guess: that is said only once every network has been read.
  const reading = guards.some((g) => !g.pending && !g.settled);
  const unread = guards.filter((g) => !g.pending && g.settled);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={c.text} colors={[c.accent]} />}>
      {/* The level first: the three numbers below set in one tap (core/new-vault-defaults). On every
          vault; one before 1.1.1 is offered only the levels it takes (GuardLevelRows). */}
      {/* Drawn from the first frame, so the page does not jump when the numbers arrive: until then a
          spinner where the shield goes and a dash for the level and the wait. */}
      <SettingsGroup>
        {guards.map((g, i) => {
          const shield = g.risk ? (
            <GuardShield level={guardShieldOf(g.risk)} size={several ? 24 : 29} />
          ) : (
            <View style={styles.shieldWait}>{g.settled ? null : <ActivityIndicator />}</View>
          );
          const level = g.risk ? t(`mobile.vault.guard_level_${guardLevelOf(g.risk)}`) : '—';
          const delay = g.risk ? fmtRiskValue('timelock', g.risk.timelock, t) : null;
          const open = mine(g)
            ? () => {
                actOn(g.network);
                nav.navigate('GuardLevel');
              }
            : undefined;
          return several ? (
            <SettingsRow
              key={g.network}
              icon="guard"
              leading={<NetworkIcon network={g.network} size={29} />}
              title={networkLabel(g.network, t)}
              sub={delay ? `${level} · ${t(RISK_TITLE.timelock)} ${delay}` : level}
              right={shield}
              onPress={open}
              chevron={!!open}
              last={i === guards.length - 1}
            />
          ) : (
            <SettingsRow
              key={g.network}
              icon="guard"
              leading={shield}
              title={t('mobile.vault.guard_level')}
              sub={level}
              value={delay ? `${t(RISK_TITLE.timelock)} ${delay}` : undefined}
              onPress={open}
              last
            />
          );
        })}
      </SettingsGroup>
      {waiting.length === 0 || unread.length > 0 ? (
        // An empty card rather than a line floating on its own: the page has the same shape
        // with nothing waiting as with something, and the answer sits where the changes would.
        // Loading is the same card with a spinner in it, as History's.
        <SettingsGroup label={t('mobile.vault.pending_section')}>
          <View style={styles.emptyRow}>
            {unread.length > 0 ? (
              <Text style={styles.empty}>{t('mobile.home.activity_incomplete', {networks: unread.map((g) => networkLabel(g.network, t)).join(', ')})}</Text>
            ) : reading ? (
              <ActivityIndicator />
            ) : (
              <Text style={styles.empty}>{t('mobile.vault.pending_none')}</Text>
            )}
          </View>
        </SettingsGroup>
      ) : null}
      {/* A network at a time: each has its own delay, and its own lock to stop what is waiting. */}
      {waiting.map((g) => {
        const items = g.pending!;
        const label = several ? `${t('mobile.vault.pending_section')} · ${networkLabel(g.network, t)}` : t('mobile.vault.pending_section');
        return (
          <React.Fragment key={g.network}>
            {/* Two cards: what is being added or changed, then what is being removed — a removal is
                the one that takes something away, so it is never mixed into the rest. */}
            {[items.filter((p) => p.kind !== 'whitelistRemove'), items.filter((p) => p.kind === 'whitelistRemove')].map((group, k, all) =>
              group.length === 0 ? null : (
                // The section's title goes on whichever card comes first.
                <SettingsGroup key={k} label={all.findIndex((x) => x.length > 0) === k ? label : undefined}>
                  {group.map((p, i) => (
                    <PendingRow
                      key={`${p.kind}:${'address' in p ? p.address : ''}:${p.at}`}
                      at={Number(p.at)}
                      now={now}
                      timelock={Number(g.risk?.timelock ?? 0n)}
                      title={pendingTitle(p, t, (a) => recipientName(names, g.network, a))}
                      value={pendingValue(p, t)}
                      {...pendingExtras(p)}
                      // A new asset manager's permissions are a list, so they open in a sheet rather than crowd the row.
                      onPress={p.kind === 'newAssetManager' ? () => setPermsOf(p.perms) : undefined}
                      onCancel={mine(g) && cancelFor(p) ? () => cancel(g.network, p) : undefined}
                      cancelling={g.network === front && busy === `cancel-${p.kind}`}
                      // Only what this phone has read from the vault itself is offered to be called off.
                      cancelDisabled={watched.has(g.network) || !g.checked || busy !== null || toCancel !== null || (g.network === front && !ready)}
                      onMatured={() => void read()}
                      last={i === group.length - 1}
                    />
                  ))}
                </SettingsGroup>
              ),
            )}
            {/* The one thing to do about a change the owner did not ask for: lock before it lands. */}
            {mine(g) ? (
              <SettingsGroup>
                <Pressable
                  style={({pressed}) => [styles.notMe, (pressed || watched.has(g.network)) && styles.pressed]}
                  disabled={watched.has(g.network)}
                  onPress={() => setNotMe(g.network)}>
                  <Text style={styles.notMeText}>{t(watched.has(g.network) ? 'mobile.watch.label' : 'mobile.vault.pending_not_me')}</Text>
                </Pressable>
              </SettingsGroup>
            ) : null}
          </React.Fragment>
        );
      })}
      {/* What went through: the same titles and values, a check where the ring was, and when it was
          requested and took effect. Always there, so the page has the same shape loading, empty or
          full: a spinner while the first read is out, a line when nothing has gone through or the
          read failed, else the rows. A new delegate's permissions open in the same sheet as a
          pending one's. */}
      {/* Two histories behind two tabs: what loosened the smart wallet after waiting out the
          security delay, and what made it stricter — at once, with no wait. */}
      <View style={styles.historyBlock}>
        <CategoryTabs
          tabs={HISTORY_TABS.map((k) => ({key: k, label: t(k === 'delays' ? 'mobile.vault.history_delays' : 'mobile.vault.history_strengthen')}))}
          value={tab}
          onChange={pickTab}
        />
        {/* The two lists side by side, swiped or tapped between as Overview's Assets and Stocks are.
            The pager's height follows the page in view, so a short list does not keep a long one's space. */}
        <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
          {pageW > 0 ? (
            <Animated.ScrollView
              ref={pagerRef as never}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              style={pagerStyle}
              scrollEventThrottle={16}
              onScroll={Animated.event([{nativeEvent: {contentOffset: {x: pagerX}}}], {useNativeDriver: false})}
              onMomentumScrollEnd={(e) => settleTab(e.nativeEvent.contentOffset.x)}>
              {HISTORY_TABS.map((k) => (
                <View key={k} style={{width: pageW}}>
                  <View
                    style={styles.page}
                    onLayout={(e) => {
                      // Read the height now: the event is pooled and recycled before an updater runs.
                      const h = e.nativeEvent.layout.height;
                      setPageH((prev) => (prev[k] === h ? prev : {...prev, [k]: h}));
                    }}>
                    <SettingsGroup>
                      {(k === 'delays' ? history : strengthened) === undefined ? (
                        <View style={styles.emptyRow}>
                          <ActivityIndicator />
                        </View>
                      ) : k === 'delays' ? (
                        history === null || !history?.length ? (
                          <View style={styles.emptyRow}>
                            <Text style={styles.empty}>{t(history === null ? 'mobile.vault.history_failed' : 'mobile.vault.history_none')}</Text>
                          </View>
                        ) : (
                          history.slice(0, 50).map((p, i, all) => (
                            <Pressable
                              key={`${p.network}:${p.txHash}:${p.kind}:${p.effectiveAt}`}
                              style={({pressed}) => [styles.done, i < all.length - 1 && styles.doneDivider, pressed && p.kind === 'newAssetManager' && styles.pressed]}
                              onPress={p.kind === 'newAssetManager' ? () => setPermsOf(p.perms) : undefined}
                              disabled={p.kind !== 'newAssetManager'}>
                              {/* The pending row's ring, run all the way round, with the wait it sat out in the middle. */}
                              <ProgressRing done={1} left={p.effectiveAt - p.queuedAt} tint={c.success} />
                              <View style={styles.doneText}>
                                <View style={styles.doneLine}>
                                  <Text style={styles.doneTitle} numberOfLines={1}>{pendingTitle(p, t, (a) => recipientName(names, p.network, a))}</Text>
                                  {several ? <NetworkIcon network={p.network} size={14} /> : null}
                                </View>
                                <Text style={styles.doneValue} numberOfLines={1} ellipsizeMode="middle">{pendingValue(p, t)}</Text>
                                {/* The wait it sat out: when it was requested, and when it took effect. */}
                                <Text style={styles.doneDate}>{t('mobile.vault.history_requested', {date: when(p.queuedAt)})}</Text>
                                <Text style={styles.doneDate}>{t('mobile.vault.history_effective', {date: when(p.effectiveAt)})}</Text>
                              </View>
                            </Pressable>
                          ))
                        )
                      ) : strengthened === null || !strengthened?.length ? (
                        <View style={styles.emptyRow}>
                          <Text style={styles.empty}>{t(strengthened === null ? 'mobile.vault.history_failed' : 'mobile.vault.strengthen_none')}</Text>
                        </View>
                      ) : (
                        strengthened.slice(0, 50).map((s, i, all) => (
                          <View key={`${s.network}:${s.txHash}:${s.kind}:${i}`} style={[styles.done, i < all.length - 1 && styles.doneDivider]}>
                            {/* A bolt, not a ring: nothing was waited out. */}
                            <Svg width={DONE_RING} height={DONE_RING} viewBox="0 0 24 24">
                              <Circle cx={12} cy={12} r={11} fill={c.success} />
                              <Path d="M13 5 7.5 13H12l-1 6 5.5-8H12z" fill="#fff" />
                            </Svg>
                            <View style={styles.doneText}>
                              <View style={styles.doneLine}>
                                <Text style={styles.doneTitle} numberOfLines={1}>{strengthenTitle(s, t, (a) => recipientName(names, s.network, a))}</Text>
                                {several ? <NetworkIcon network={s.network} size={14} /> : null}
                              </View>
                              {strengthenValue(s, t) ? (
                                <Text style={styles.doneValue} numberOfLines={1} ellipsizeMode="middle">{strengthenValue(s, t)}</Text>
                              ) : null}
                              <Text style={styles.doneDate}>{t('mobile.vault.history_instant', {date: when(s.at)})}</Text>
                            </View>
                          </View>
                        ))
                      )}
                    </SettingsGroup>
                  </View>
                </View>
              ))}
            </Animated.ScrollView>
          ) : null}
        </View>
      </View>
      {/* Why these wait: the timelock, said without the word. */}
      <Sheet visible={aboutOpen} title={t('mobile.vault.timelock_page_title')} onClose={() => setAboutOpen(false)}>
        <View style={styles.about}>
          <Text style={styles.notMeIntro}>{t('mobile.vault.timelock_intro')}</Text>
        </View>
      </Sheet>
      <Sheet visible={notMe !== null} title={t('mobile.vault.not_me_title')} onClose={() => setNotMe(null)}
        onClosed={() => {
          const action = lockNext.current;
          lockNext.current = null;
          if (action) nav.navigate('VaultLockAction', {action});
        }}>
        <View style={styles.notMeBody}>
          <Text style={styles.notMeIntro}>{t('mobile.vault.not_me_intro')}</Text>
          <View style={styles.notMeOption}>
            <Text style={styles.notMeHint}>{t('mobile.vault.emergency_lock_hint')}</Text>
            <Button title={t('mobile.vault.emergency_lock')} onPress={() => lockWith('emergency')} />
          </View>
          <View style={styles.notMeOption}>
            <Text style={styles.notMeHint}>{t('mobile.vault.forever_lock_hint')}</Text>
            <Button title={t('mobile.vault.forever_lock')} variant="danger" onPress={() => lockWith('forever')} />
          </View>
        </View>
      </Sheet>
      <Sheet visible={permsOf !== null} title={t('mobile.vault.permissions')} onClose={() => setPermsOf(null)}>
        <SettingsGroup>
          {PERM_ROWS.map((r, i) => (
            <OptionRow key={r.bit} title={t(r.key)} checked={((permsOf ?? 0) & r.bit) !== 0} last={i === PERM_ROWS.length - 1} />
          ))}
        </SettingsGroup>
      </Sheet>
      {sheet}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    shieldWait: {width: 29, height: 29, alignItems: 'center', justifyContent: 'center'},
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 24},
    about: {paddingHorizontal: 4, paddingBottom: 24},
    emptyRow: {paddingVertical: 22, paddingHorizontal: 16, alignItems: 'center'},
    empty: {color: c.subtext, fontSize: 15, textAlign: 'center'},
    // Sized to the bar's 44 like the trade menu's: the native bar anchors a custom view by its bottom.
    notMe: {minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16},
    notMeText: {color: c.danger, fontSize: 16, fontWeight: '600'},
    notMeBody: {gap: 20, paddingTop: 4},
    notMeIntro: {color: c.text, fontSize: 15, lineHeight: 21},
    notMeOption: {gap: 10},
    notMeHint: {color: c.subtext, fontSize: 13, lineHeight: 19},
    pressed: {opacity: 0.6},
    done: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: c.card},
    doneDivider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border},
    doneText: {flex: 1, gap: 3},
    doneLine: {flexDirection: 'row', alignItems: 'center', gap: 6},
    doneTitle: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    doneValue: {color: c.subtext, fontSize: 13},
    doneDate: {color: c.subtext, fontSize: 12, fontVariant: ['tabular-nums']},
    historyBlock: {gap: 8},
    // Each page on its own, its card's top at the page's top: the pager measures this for its height.
    page: {alignSelf: 'flex-start', width: '100%'},
  });
