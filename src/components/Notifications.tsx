import React, {useState} from 'react';
import {ActivityIndicator, Alert, Pressable, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import Svg, {Path} from 'react-native-svg';
import type {Address} from 'viem';
import type {RootStackParamList} from '@/App';
import {ActionIcon} from '@/components/ActionIcon';
import {GasIcon} from '@/components/GasIcon';
import {useMultisigsWaiting} from '@/components/MultisigWaiting';
import {useTestCoinsOffer} from '@/components/TestCoins';
import {TokenIcon} from '@/components/TokenIcon';
import {WalletIcon} from '@/components/WalletIcon';
import {isTronNetwork, NATIVE, type Network} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {FEE_TIP_DISMISSED, feeTipSeenKey, getFlag, setFlag} from '@/core/prefs';
import {multisigEntryOf, useVaults, vaultLabel} from '@/core/vault-store';
import {useGuardedWallets} from '@/vault/account-guards';
import {useGuardSummary} from '@/vault/all-guards';
import type {AllHoldings} from '@/vault/all-holdings';
import {coinsAt, hadTestCoins, hasTestCoins} from '@/vault/test-coins';
import {useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

type Wallet = {index: number; address: Address};
type Notice = {
  key: string;
  icon: React.ReactNode;
  title: string;
  body?: string;
  /** Something to look at now: its words in red. */
  urgent?: boolean;
  busy?: boolean;
  onPress?: () => void;
  onClose?: () => void;
};

/**
 * Home's notification area, under the total: all there is to tell about the wallet's accounts in one card, a row
 * each, what needs its owner first. Security changes waiting, a multisig's requests, test coins to be had, and that
 * no ETH is needed. Not there with nothing to tell.
 */
export function Notifications({wallets, networks, all, reload, toFront}: {wallets: Wallet[]; networks: Network[]; all: AllHoldings; reload: number; toFront: (index: number) => void}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.activeIndex);
  const network = useNetwork((s) => s.network);

  const changes = useGuardSummary(useGuardedWallets().flatMap((w) => w.sources), true, reload)?.waiting ?? 0;

  // Its row opens the account through the multisig's own entry: the one its owners sign by.
  const multisigs = useMultisigsWaiting(
    wallets.flatMap((w) => multisigEntryOf(w.index, vaults) ?? []),
    networks.filter((n) => !isTronNetwork(n)),
    reload,
  );

  // What is for a wallet of this phone's: the one in front, else the first that is.
  const entries = wallets.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []);
  const watched = useWatchOnly(entries, networks);
  const usable = wallets.filter((w) => !watched.has(w.index));
  const mine = usable.find((w) => w.index === front) ?? usable[0];
  const coins = useTestCoinsOffer(
    // Once one of the accounts has had some they are not offered for the next: Trade does that, where it lacks them.
    mine
      ? networks
          .filter((n) => hasTestCoins(n) && !usable.some((w) => w.index !== mine.index && (hadTestCoins(n, w.address) || coinsAt(all.rows, n, w.index, true))))
          .map((n) => ({network: n, vault: mine.address, holds: coinsAt(all.rows, n, mine.index, all.ready && !all.missing.includes(n))}))
      : [],
    vaults.find((v) => v.index === mine?.index)?.owner,
    all.refresh,
  );

  const tipKey = mine ? feeTipSeenKey(network, mine.address) : null;
  const [, setTipClosed] = useState(0);
  // Only once every balance is read: an empty figure while it loads is not an empty wallet.
  const empty = !!mine && all.ready && !all.missing.length && !all.rows.some((r) => (r.total ?? 0) > 0);
  const closeTip = () => {
    const close = (key: string | null) => () => {
      if (key) setFlag(key, true);
      setTipClosed((n) => n + 1);
    };
    Alert.alert(t('mobile.home.fee_tip_close_title'), undefined, [
      {text: t('mobile.home.fee_tip_i_know'), onPress: close(tipKey)},
      {text: t('mobile.home.fee_tip_never'), onPress: close(FEE_TIP_DISMISSED)},
    ]);
  };

  const notices: Notice[] = [
    ...(changes
      ? [{key: 'security', icon: <ActionIcon name="guard" color={c.danger} size={24} />, title: t('mobile.widgets.changes_waiting', {n: changes}), urgent: true, onPress: () => nav.navigate('AccountSecurity')}]
      : []),
    ...multisigs
      .filter((m) => m.waiting > 0)
      .sort((a, b) => Number(b.toSign > 0) - Number(a.toSign > 0))
      .map((m) => ({
        key: `multisig:${m.entry.index}`,
        icon: <WalletIcon icon={m.entry.icon} of={m.entry.index} size={28} />,
        title: vaultLabel(m.entry, (n) => t('mobile.app.vault_n', {n})),
        body: m.toSign ? t('mobile.widgets.multisig_you', {n: m.toSign}) : t('mobile.widgets.multisig_others', {n: m.waiting}),
        urgent: m.toSign > 0,
        onPress: () => {
          toFront(m.entry.index);
          nav.navigate('Transactions', {tab: 'waiting'});
        },
      })),
    ...(coins.ready
      ? [{key: 'coins', icon: <TokenIcon symbol="USDC" size={28} />, title: t('mobile.testcoins.get'), body: t('mobile.testcoins.body'), busy: coins.busy, onPress: coins.get}]
      : []),
    ...(empty && !getFlag(FEE_TIP_DISMISSED) && !(tipKey && getFlag(tipKey))
      ? [{key: 'fee', icon: <GasIcon color={c.accent} size={24} />, title: t('mobile.home.fee_tip_title', {coin: NATIVE[network].symbol}), body: t('mobile.home.fee_tip_body'), onClose: closeTip}]
      : []),
  ];
  if (!notices.length) return null;
  return (
    <View style={styles.card}>
      {notices.map((n, i) => (
        <Pressable key={n.key} onPress={n.onPress} disabled={!n.onPress || n.busy} style={({pressed}) => [styles.row, i > 0 && styles.line, pressed && styles.pressed]} accessibilityRole={n.onPress ? 'button' : 'text'}>
          <View style={styles.icon}>{n.icon}</View>
          <View style={styles.text}>
            <Text style={styles.title}>{n.title}</Text>
            {n.body ? <Text style={[styles.body, n.urgent && styles.urgent]}>{n.body}</Text> : null}
          </View>
          {n.busy ? (
            <ActivityIndicator size="small" color={c.accent} />
          ) : n.onClose ? (
            <Pressable onPress={n.onClose} hitSlop={14} accessibilityRole="button" accessibilityLabel={t('common.close')}>
              <Svg width={14} height={14} viewBox="0 0 24 24">
                <Path d="M6 6l12 12M18 6L6 18" stroke={c.subtext} strokeWidth={2.4} strokeLinecap="round" />
              </Svg>
            </Pressable>
          ) : (
            <Text style={styles.chev}>›</Text>
          )}
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, minHeight: 56},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    icon: {width: 28, alignItems: 'center'},
    text: {flex: 1, gap: 2},
    title: {color: c.text, fontSize: 15, fontWeight: '600'},
    body: {color: c.textMuted, fontSize: 13, lineHeight: 18},
    urgent: {color: c.danger},
    chev: {color: c.subtext, fontSize: 20},
    pressed: {opacity: 0.6},
  });
