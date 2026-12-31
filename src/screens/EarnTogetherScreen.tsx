import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {formatUnits, type Address} from 'viem';
import type {RootStackParamList} from '@/App';
import {AccountPicker} from '@/components/AccountPicker';
import {Amount} from '@/components/Amount';
import {CalendarButton} from '@/components/EarnBar';
import {ProgressRing, leftUnit} from '@/components/ProgressRing';
import {TokenIcon} from '@/components/TokenIcon';
import {useVaultWrite} from '@/components/useVaultWrite';
import {WalletIcon} from '@/components/WalletIcon';
import {walletToFront} from '@/components/WalletsSheet';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {earnAllRows, earnTogether} from '@/core/earn-all';
import {isTronNetwork} from '@/core/chain';
import {inTurns} from '@/core/join-orders';
import {displaySymbol, fmtNum} from '@/core/format';
import {useNetwork} from '@/core/network-store';
import {actOn} from '@/core/network-view';
import {usePageWallets} from '@/core/page-wallets';
import {protocolDisplayName} from '@/core/protocols';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {routeApy, useAllApy} from '@/vault/all-apy';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {getAutoYields} from '@/vault/autoyield';
import {useEarnMenus} from '@/vault/earn-menus';
import {closedPosition, earnedRaw, fetchFlows} from '@/vault/flows';
import {claimLido, fetchLidoEta, fetchLidoWait, getLidoUnstake, isQueuedStake, NO_UNSTAKE, queueSymbol, queueUnits, type LidoUnstake} from '@/vault/lido';
import {AT_ONCE} from '@/vault/orders-of';
import {TRON_STAKE, tronUnstakeDays} from '@/vault/tron-stake';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** A read that has not answered by then is taken as failed. */
const LATE_MS = 15_000;

type Mode = 'deposit' | 'withdraw' | 'claim';
type Form = RootStackParamList['EarnAction'];

/**
 * One Earn position of all the wallet's accounts together, on one network: what they have in it, have made and have free, and what is
 * leaving it. Which account is asked only to put money in, take it out or claim it. What is one account's alone (the automatic
 * deposit, Bitty's fee) is on that one's page (EarnDetailScreen).
 */
export function EarnTogetherScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {params} = useRoute<RouteProp<RootStackParamList, 'EarnDetail'>>();
  const {protocol, asset, name, lend} = params;
  // The one it was opened on: choosing an account can bring another to the front.
  const [network] = useState(() => useNetwork.getState().network);
  const normal = useWalletMode(network);
  const offered = usePageWallets();
  const vaults = useVaults((s) => s.vaults);
  const networks = useMemo(() => [network], [network]);
  const all = useWalletsHoldings(offered, networks, true);
  const route = useEarnMenus()
    .filter((m) => m.network === network)
    .flatMap((m) => (lend ? m.lend : m.stake))
    .find((r) => r.protocol.toLowerCase() === protocol.toLowerCase() && r.asset.address.toLowerCase() === asset.toLowerCase());
  const [tick, setTick] = useState(0);
  const rates = useAllApy(useMemo(() => (route ? [{network, routes: [route]}] : []), [network, route]), tick);
  const rate = route ? routeApy(rates.apyOn(network), route) : null;

  const rows = route ? earnAllRows(offered.map((w) => ({network, wallet: w.index, routes: [route], held: all.slotOf(network, w.index), has: true, apy: () => null})), 0) : [];
  const of = (index: number) => rows.find((r) => r.wallet === index);
  const sum = earnTogether(rows)[0];
  /** Of all of them; with one unread it would pass for the whole. */
  const whole = (k: 'amount' | 'free') => (sum?.of?.some((r) => r[k] == null) ? null : sum?.[k]);
  const symbol = route?.asset.symbol ?? params.symbol;
  const sym = displaySymbol(symbol);
  const decimals = route?.asset.decimals;
  useLayoutEffect(() => {
    nav.setOptions({headerRight: () => <CalendarButton onPress={() => nav.navigate('DailyEarnings', {protocol, asset, symbol: sym, decimals, all: true})} />});
  }, [nav, protocol, asset, sym, decimals]);
  const said = (n: number | null | undefined) => (n == null ? '—' : `${fmtNum(n)} ${sym}`);
  // One only this phone can look at there can put nothing in and take nothing out.
  const canUse = (index: number) => !all.slotOf(network, index)?.some((r) => r.viewOnly);
  const has = (index: number, mode: Mode) => (mode === 'claim' ? claimOf(index) > 0n : ((mode === 'deposit' ? of(index)?.free : of(index)?.amount) ?? 0) > 0) && canUse(index);
  const can = (mode: Mode) => offered.some((w) => has(w.index, mode));

  // What was made by an account that has taken all of it out again is in its ledger only: what is held says nothing of it.
  const closed = lend || !isTronNetwork(network) ? offered.filter((w) => of(w.index)?.amount === 0).map((w) => w.address).join(',') : '';
  const [before, setBefore] = useState<{of: string; made: number} | null>(null);
  useEffect(() => {
    if (!closed || decimals == null) return;
    let live = true;
    void inTurns(closed.split(','), AT_ONCE, async (address) => {
      const raw = earnedRaw(closedPosition(protocol, asset, lend ? 'supplied' : 'staked'), await fetchFlows(address, network), network);
      return raw == null ? 0 : Number(formatUnits(raw, decimals));
    })
      .then((made) => live && setBefore({of: closed, made: made.reduce((a, b) => a + b, 0)}))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [closed, decimals, protocol, asset, lend, network, tick]);
  // All of them or nothing: short of one it would say too little.
  const earned = !rows.length || rows.some((r) => r.amount == null) || (closed && before?.of !== closed) ? null : (sum?.earned ?? 0) + (closed ? before!.made : 0);

  // What is leaving a stake, of each account; read again as what is queued changes.
  const queued = isQueuedStake(name);
  const everyone = offered.map((w) => `${w.index}:${w.address}`).join(',');
  const inQueue = sum?.queued ?? 0;
  const [queues, setQueues] = useState<{of: string; by: Record<string, LidoUnstake | null>} | null>(null);
  useEffect(() => {
    if (!queued || !everyone) return;
    let live = true;
    void inTurns(everyone.split(','), AT_ONCE, async (id) => {
      const [index, address] = id.split(':');
      // One that cannot be read leaves the others theirs to claim.
      return [index, await getLidoUnstake(address as Address, protocol as Address, network).catch(() => null)] as const;
    })
      .then((got) => live && setQueues({of: everyone, by: Object.fromEntries(got)}))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [queued, everyone, inQueue, protocol, network, tick]);
  const its = queues?.of === everyone ? queues.by : null;
  const read = its ? Object.values(its).filter((q) => q != null) : [];
  // Short of one, the sum would say too little.
  const queue = its && read.length === Object.keys(its).length ? read.reduce((a, q) => ({unstaking: a.unstaking + q.unstaking, claimable: a.claimable + q.claimable}), {unstaking: 0n, claimable: 0n}) : null;
  const ready = !!queue && queue.claimable > 0n;
  const coins = (raw?: bigint) => (raw == null ? '—' : `${fmtNum(Number(formatUnits(raw, queueUnits(network))))} ${queueSymbol(network)}`);
  const claimOf = (index: number) => its?.[index]?.claimable ?? 0n;

  // The wait: for one asked for now, and for the last of what all of them have in the queue.
  const isTron = name === TRON_STAKE;
  const [wait, setWait] = useState<number | null>(null);
  useEffect(() => {
    if (!queued || isTron) return;
    let live = true;
    fetchLidoWait(network)
      .then((w) => live && setWait(w))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [queued, isTron, network]);
  const inDays = (n: number) => (n === 1 ? t('mobile.earn.unstake_wait_one') : t('mobile.earn.unstake_wait', {n}));
  const waitText = isTron ? inDays(tronUnstakeDays(network)) : wait == null ? null : `~${wait >= 86_400 ? inDays(Math.round(wait / 86_400)) : leftUnit(wait, t).join(' ')}`;
  const [eta, setEta] = useState<{start: number; end: number} | null>(null);
  const pending = read.flatMap((q) => q.pendingIds).join(',');
  useEffect(() => {
    setEta(null);
    if (!pending || isTron) return;
    let live = true;
    fetchLidoEta(network, pending.split(',').map(BigInt))
      .then((e) => live && setEta(e))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pending, isTron, network]);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (!eta) return;
    const id = setInterval(() => setNow(Date.now() / 1000), 60_000);
    return () => clearInterval(id);
  }, [eta]);

  const nameOf = (index: number) => {
    const v = vaults.find((x) => x.index === index);
    return !v ? '' : normal ? t('mobile.account.wallet_n', {n: walletNumber(v, vaults)}) : vaultLabel(v, (n) => t('mobile.app.vault_n', {n}));
  };
  const iconOf = (index: number, size: number) => <WalletIcon icon={vaults.find((v) => v.index === index)?.icon} of={normal ? undefined : index} size={size} />;
  /** What is opened next is of the account in front, on the network in front. */
  const toFront = (w: (typeof offered)[number]) => {
    walletToFront(w, normal);
    actOn(network);
  };

  /** The page of the account in front alone. */
  const openOne = () => nav.push('EarnDetail', {protocol, asset, symbol, name, lend});

  // Which account, asked for one of the two; then its form.
  const [mode, setMode] = useState<Mode>('deposit');
  const [asking, setAsking] = useState(false);
  const then = useRef<(() => void) | null>(null);
  const [taking, setTaking] = useState(false);
  const form: Form = {mode: mode === 'deposit' ? 'deposit' : 'withdraw', protocol, asset, symbol, decimals: route?.asset.decimals ?? 18, lend};
  const ask = (which: Mode) => {
    setMode(which);
    setAsking(true);
  };
  // The claim is the account in front's: asked to confirm once the one chosen is there.
  const claim = useVaultWrite(() => {
    all.refresh();
    setTick((n) => n + 1);
  });
  const [claiming, setClaiming] = useState<(typeof offered)[number] | null>(null);
  const canClaim = !claiming && !claim.busy && can('claim');
  const claimReady = !!claiming && claim.ready && claim.network === network && claim.vault?.toLowerCase() === claiming.address.toLowerCase();
  useEffect(() => {
    if (!claiming) return;
    if (claimReady) {
      const {claimable, claimableIds} = its?.[claiming.index] ?? NO_UNSTAKE;
      setClaiming(null);
      if (claimableIds.length) claim.run('claim', `${t('vault.claim')} · ${coins(claimable)}`, (b) => claimLido({...b, protocol: protocol as Address, ids: claimableIds}));
      return;
    }
    // Cannot be from here: that account's own page, which says why.
    const late = setTimeout(() => {
      setClaiming(null);
      if (nav.isFocused()) openOne();
    }, LATE_MS / 3);
    return () => clearTimeout(late);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once it can be
  }, [claiming, claimReady]);

  const [pulled, setPulled] = useState(false);
  const loading = all.loading || rates.loading;
  useEffect(() => {
    if (!loading) setPulled(false);
  }, [loading]);

  return (
    <>
      <ScrollView
        style={styles.page}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical
        refreshControl={
          <RefreshControl
            refreshing={pulled && loading}
            onRefresh={() => {
              setPulled(true);
              setTick((n) => n + 1);
              all.refresh();
            }}
            tintColor={c.text}
            colors={[c.accent]}
          />
        }>
        <View style={styles.head}>
          <TokenIcon symbol={symbol} size={40} network={network} />
          <View style={styles.text}>
            <Text style={styles.sym}>{sym}</Text>
            <Text style={styles.sub}>{protocolDisplayName(name)}</Text>
          </View>
          {rate != null ? (
            <View style={styles.apy}>
              <Text style={styles.apyText}>{t('mobile.earn.apy_rate', {rate: rate.toFixed(2)})}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Line label={t('mobile.earn.detail_position')} value={said(whole('amount'))} />
          <Line label={t('mobile.earn.detail_earned')} value={earned != null && earned > 0 ? `+${said(earned)}` : said(earned)} good={!!earned} />
          <Line label={t('vault.balance')} value={said(whole('free'))} />
        </View>

        {/* As on one account's page: always there on such a stake, so the place to look is known before anything is in it. */}
        {queued ? (
          <View style={styles.card}>
            {waitText ? <Line label={t('mobile.earn.unstake_wait_label')} value={waitText} /> : null}
            <View style={styles.row}>
              <Text style={styles.label}>{t('vault.unstaking')}</Text>
              <View style={styles.right}>
                {eta && queue && queue.unstaking > 0n ? (
                  <>
                    <ProgressRing size={16} calm done={Math.min(1, Math.max(0, (now - eta.start) / (eta.end - eta.start)))} left={eta.end - now} />
                    <Text style={styles.eta}>~{leftUnit(eta.end - now, t).join(' ')}</Text>
                  </>
                ) : null}
                <Text style={styles.value}>
                  <Amount v={coins(queue?.unstaking)} size={15} />
                </Text>
              </View>
            </View>
            <View style={styles.row}>
              <Text style={styles.label}>{t('vault.claimable')}</Text>
              <View style={styles.right}>
                <Text style={[styles.value, ready && {color: c.success}]}>
                  <Amount v={coins(queue?.claimable)} size={15} color={ready ? c.success : undefined} />
                </Text>
                <Pressable
                  style={({pressed}) => [styles.claim, !canClaim && styles.off, pressed && styles.pressed]}
                  disabled={!canClaim}
                  hitSlop={6}
                  onPress={() => ask('claim')}
                  accessibilityRole="button">
                  <Text style={styles.claimText}>{t('vault.claim')}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          <Pressable style={[styles.btn, styles.out]} disabled={taking || !can('withdraw')} onPress={() => ask('withdraw')} accessibilityRole="button">
            {taking ? (
              <ActivityIndicator color={c.subtext} />
            ) : (
              <Text style={[styles.outText, !can('withdraw') && {color: c.subtext}]} numberOfLines={1}>
                {t('vault.withdraw')}
              </Text>
            )}
          </Pressable>
          <Pressable style={[styles.btn, styles.in, !can('deposit') && styles.off]} disabled={taking || !can('deposit')} onPress={() => ask('deposit')} accessibilityRole="button">
            <Text style={styles.inText} numberOfLines={1}>
              {t(lend ? 'vault.supply' : 'vault.deposit')}
            </Text>
          </Pressable>
        </View>
      </ScrollView>

      {claim.sheet}
      {/* Each with what it could put in, take out or claim. */}
      <AccountPicker
        visible={asking}
        title={t('mobile.account.choose_wallet')}
        items={offered.map((w) => ({
          key: String(w.index),
          label: nameOf(w.index),
          icon: iconOf(w.index, 32),
          value: mode === 'claim' ? coins(claimOf(w.index)) : said(mode === 'deposit' ? of(w.index)?.free : of(w.index)?.amount),
          disabled: !has(w.index, mode),
        }))}
        onSelect={(key) => {
          const w = offered.find((x) => String(x.index) === key);
          if (!w) return;
          then.current = () => {
            toFront(w);
            if (mode === 'claim') setClaiming(w);
            else if (mode === 'withdraw') setTaking(true);
            else nav.navigate('EarnAction', {...form, max: String(of(w.index)?.free ?? 0)});
          };
        }}
        onClose={() => setAsking(false)}
        onClosed={() => {
          const go = then.current;
          then.current = null;
          go?.();
        }}
      />
      {taking ? (
        <Withdrawal
          form={form}
          network={network}
          onReady={(ready) => {
            setTaking(false);
            if (!nav.isFocused()) return;
            if (ready) nav.navigate('EarnAction', ready);
            // Not read: that account's own page, which says what it knows and reads it again.
            else openOne();
          }}
        />
      ) : null}
    </>
  );
}

/** Reads, for the account in front, what the withdrawal form is told by that account's own page: exactly what is in it, and whether it is put back by itself. Null where it could not be read. */
function Withdrawal({form, network, onReady}: {form: Form; network: ReturnType<typeof useNetwork.getState>['network']; onReady: (form: Form | null) => void}) {
  const bal = useVaultBalances(network);
  const pos = useVaultPositions(bal.readAt, network);
  const done = useRef(false);
  const settled = pos.loaded && !pos.loading;
  useEffect(() => {
    const late = setTimeout(() => {
      if (done.current) return;
      done.current = true;
      onReady(null);
    }, LATE_MS);
    return () => clearTimeout(late);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  useEffect(() => {
    if (!settled) return;
    let live = true;
    void (async () => {
      const position = pos.positions.find((p) => p.symbol === form.symbol && p.protocol?.toLowerCase() === form.protocol?.toLowerCase());
      const auto = position && bal.vault ? await getAutoYields(bal.vault, network, [form.asset as Address]) : null;
      if (!live || done.current) return;
      done.current = true;
      onReady(
        position
          ? {
              ...form,
              max: position.formatted,
              autoOn: (auto?.get(form.asset!.toLowerCase()) ?? '').toLowerCase() === form.protocol!.toLowerCase(),
              firstDeposit: !!position.noClone,
            }
          : null,
      );
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once it is read
  }, [settled, pos.positions]);
  return null;
}

function Line({label, value, good}: {label: string; value: string; good?: boolean}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, good && {color: c.success}]}>
        <Amount v={value} size={15} color={good ? c.success : undefined} />
      </Text>
    </View>
  );
}

// As EarnDetailScreen, the same page for one account.
const makeStyles = (c: Colors) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, paddingTop: 8, paddingBottom: 32, gap: 12},
    head: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 4},
    text: {flex: 1},
    sym: {color: c.text, fontSize: 20, fontWeight: '700'},
    sub: {color: c.subtext, fontSize: 13, marginTop: 2},
    apy: {backgroundColor: c.successSoft, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4},
    apyText: {color: c.success, fontSize: 13, fontWeight: '700'},
    card: {backgroundColor: c.card, borderRadius: 20, borderCurve: 'continuous', padding: 16, gap: 10},
    row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12},
    label: {color: c.subtext, fontSize: 14, flexShrink: 1},
    value: {color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
    right: {flexDirection: 'row', alignItems: 'center', gap: 6},
    eta: {color: c.subtext, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'], marginRight: 4},
    claim: {backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, marginLeft: 4},
    claimText: {color: c.onAccent, fontSize: 14, fontWeight: '700'},
    actions: {flexDirection: 'row', gap: 12, marginTop: 8},
    btn: {flex: 1, minHeight: 50, paddingVertical: 8, borderRadius: 25, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12},
    out: {backgroundColor: c.buttonSecondary},
    in: {backgroundColor: c.accent},
    off: {opacity: 0.5},
    inText: {color: c.onAccent, fontSize: 17, fontWeight: '700'},
    outText: {color: c.textMuted, fontSize: 17, fontWeight: '700'},
    pressed: {opacity: 0.6},
  });
