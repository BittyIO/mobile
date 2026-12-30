import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {GuardShield} from '@/components/GuardShield';
import {PendingRow} from '@/components/PendingRow';
import {SettingsGroup} from '@/components/SettingsRow';
import {WalletIcon} from '@/components/WalletIcon';
import {RISK_TITLE, fmtRiskValue} from '@/components/riskFormat';
import {guardLines} from '@/core/guard-lines';
import {networkLabel} from '@/core/network-store';
import {actOn} from '@/core/network-view';
import {guardLevelOf, guardShieldOf, type ShieldKind} from '@/core/new-vault-defaults';
import {useVaults, walletKeyOf} from '@/core/vault-store';
import {recipientName, useRecipientNames} from '@/core/recipient-names';
import type {Network} from '@/core/chain';
import {pendingExtras, pendingTitle, pendingValue} from '@/screens/PendingChangesScreen';
import {useGuardedWallets, type GuardedWallet} from '@/vault/account-guards';
import {useGuards} from '@/vault/all-guards';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * Guard on every smart wallet of the account in front, a card each: how well it is guarded, the weakest of its
 * networks first, and every change waiting on it. Nothing is changed here: a wallet, or a change, opens that wallet's
 * own Guard page (PendingChangesScreen).
 */
export function AccountSecurityScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const names = useRecipientNames((s) => s.names);
  const wallets = useGuardedWallets();
  const {guards, load} = useGuards(wallets.flatMap((w) => w.sources), true);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const [pulled, setPulled] = useState(false);
  const onPull = () => {
    setPulled(true);
    load(true).finally(() => setPulled(false));
  };

  const of = (w: GuardedWallet) => w.sources.flatMap((s) => guards.find((g) => g.network === s.network && g.address === s.address) ?? []);
  // A clock only while something is counting down.
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const counting = guards.some((g) => g.active !== false && g.pending?.length);
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  /** On the network it is about, so that page shows it whichever networks that wallet is on. */
  const open = (w: GuardedWallet, network?: Network) => {
    const {vaults, activeIndex} = useVaults.getState();
    // In front already: maybe by the entry that signs for it, which stays.
    if (walletKeyOf(activeIndex, vaults) !== walletKeyOf(w.entry.index, vaults)) useWallet.getState().selectVault(w.entry.index);
    if (network) actOn(network);
    nav.navigate('PendingChanges');
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={pulled} onRefresh={onPull} tintColor={c.text} colors={[c.accent]} />}>
      {wallets.map((w) => {
        const its = of(w);
        const there = its.filter((g) => g.active !== false);
        const known = there.flatMap((g) => (g.risk ? [{network: g.network, shield: guardShieldOf(g.risk), level: guardLevelOf(g.risk), delay: g.risk.timelock}] : []));
        const waiting = there.flatMap((g) => (g.pending ?? []).map((p) => ({g, p}))).sort((a, b) => Number(a.p.at - b.p.at));
        // Said to be fine only once every network has answered.
        const reading = there.some((g) => !g.risk && !g.settled);
        const unread = there.filter((g) => g.settled && (!g.risk || !g.pending));
        const {same, lines} = guardLines(known);
        const levelName = (l: (typeof known)[number]['level']) => t(`mobile.vault.guard_level_${l}`);
        const list = (on: Network[]) => on.map((n) => networkLabel(n, t)).join(', ');
        return (
          <SettingsGroup key={w.entry.index}>
            <Pressable onPress={() => open(w, waiting[0]?.g.network)} style={({pressed}) => [styles.wallet, pressed && styles.pressed]} accessibilityRole="button">
              <WalletIcon icon={w.entry.icon} of={w.entry.index} size={36} />
              <View style={styles.text}>
                <Text style={styles.name} numberOfLines={1}>
                  {w.name}
                </Text>
                {its.length > 0 && there.length === 0 ? <Text style={styles.sub}>{t('mobile.home.account_activate_title')}</Text> : null}
                {same ? <Text style={styles.sub}>{`${levelName(same.level)} · ${t(RISK_TITLE.timelock)} ${fmtRiskValue('timelock', same.delay, t)}`}</Text> : null}
                {lines.map((l) => (
                  <Text key={String(l.level)} style={styles.sub}>{`${levelName(l.level)}: ${list(l.networks)}`}</Text>
                ))}
                {unread.length ? <Text style={styles.unread}>{t('mobile.home.activity_incomplete', {networks: list(unread.map((g) => g.network))})}</Text> : null}
              </View>
              {reading ? <ActivityIndicator /> : known.length ? <GuardShield level={Math.min(...known.map((g) => g.shield)) as ShieldKind} size={29} /> : null}
              <Text style={styles.chev}>›</Text>
            </Pressable>
            {waiting.map(({g, p}, i) => (
              <View key={`${g.network}:${p.kind}:${'address' in p ? p.address : ''}:${p.at}`} style={i === 0 && styles.line}>
                <PendingRow
                  at={Number(p.at)}
                  now={now}
                  timelock={Number(g.risk?.timelock ?? 0n)}
                  title={pendingTitle(p, t, (a) => recipientName(names, g.network, a))}
                  value={`${networkLabel(g.network, t)} · ${pendingValue(p, t)}`}
                  {...pendingExtras(p)}
                  onPress={() => open(w, g.network)}
                  onMatured={() => void load()}
                  last={i === waiting.length - 1}
                />
              </View>
            ))}
          </SettingsGroup>
        );
      })}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    wallet: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, minHeight: 68},
    text: {flex: 1, gap: 3},
    name: {color: c.text, fontSize: 16, fontWeight: '600'},
    sub: {color: c.subtext, fontSize: 13, lineHeight: 18},
    unread: {color: c.danger, fontSize: 13, lineHeight: 18},
    chev: {color: c.subtext, fontSize: 20},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    pressed: {opacity: 0.6},
  });
