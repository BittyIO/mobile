import React from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {getAddress} from 'viem';
import {ActionIcon} from '@/components/ActionIcon';
import {ChooseList} from '@/components/ChooseList';
import {FormSheet} from '@/components/FormSheet';
import {WalletQr} from '@/components/ReceiveSheet';
import {WalletIcon} from '@/components/WalletIcon';
import {shortAddress} from '@/core/format';
import type {Network} from '@/core/chain';
import {MOST_WALLETS, shownWallets, useWidgetWallets} from '@/core/home-widgets';
import {fmtValue} from '@/core/prices';
import type {VaultRef} from '@/core/vault-store';
import {FIT} from '@/core/text-scale';
import {useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** `total` null: not read yet, or not to be had. `entry`: a smart wallet's. */
export type WalletSum = {index: number; address: string; name: string; icon: string | undefined; total: number | null; entry?: VaultRef};

/**
 * The account's wallets on Home, a row each and all alike: its icon, its name, its QR, Send from it, and
 * all it holds at the right. A tap opens its own page. No Send for one this phone can only watch on `networks`. Which are shown, a few at most, and their order
 * are chosen in Edit widgets (kept by account `group`).
 */
export function WalletCards({
  group,
  wallets: all,
  ready,
  hidden,
  networks,
  onPress,
  onSend,
}: {
  group: string;
  wallets: WalletSum[];
  ready: boolean;
  hidden: boolean;
  networks: Network[];
  onPress: (w: WalletSum) => void;
  onSend: (w: WalletSum) => void;
}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const wallets = shownWallets(all, useWidgetWallets((s) => s.of[group]));
  const watched = useWatchOnly(wallets.flatMap((w) => w.entry ?? []), networks);
  return (
    <View style={styles.card}>
      {wallets.map((w, i) => {
        return (
          <Pressable key={w.index} onPress={() => onPress(w)} style={({pressed}) => [styles.wallet, i > 0 && styles.line, pressed && styles.pressed]} accessibilityRole="button">
            <View style={styles.who}>
              <WalletIcon icon={w.icon} of={w.entry?.index} size={30} />
              <Text style={styles.name} numberOfLines={1}>
                {w.name}
              </Text>
              <WalletQr of={w.entry ? {name: w.name, entry: w.entry} : {name: w.name, address: w.address}} />
              {watched.has(w.index) ? null : (
                <Pressable onPress={() => onSend(w)} hitSlop={{top: 14, bottom: 14, left: 4, right: 12}} style={({pressed}) => [styles.send, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${t('vault.send')}: ${w.name}`}>
                  <ActionIcon name="send" color={c.subtext} size={20} />
                </Pressable>
              )}
            </View>
            {hidden ? (
              <Text style={styles.total}>••••••</Text>
            ) : w.total == null && !ready ? (
              <ActivityIndicator size="small" color={c.subtext} />
            ) : (
              <Text {...FIT} style={styles.total}>
                {w.total == null ? '—' : fmtValue(w.total)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Which of the account's wallets, and in what order; at least one. */
export function ChooseWallets({group, wallets, visible, onClose}: {group: string; wallets: WalletSum[]; visible: boolean; onClose: () => void}) {
  const {t} = useT();
  const set = useWidgetWallets((s) => s.set);
  const shown = shownWallets(wallets, useWidgetWallets((s) => s.of[group]));
  const item = (w: WalletSum) => ({key: w.address, name: w.name, sub: shortAddress(getAddress(w.address)), icon: <WalletIcon icon={w.icon} of={w.entry?.index} size={36} />});
  return (
    <FormSheet visible={visible} bare onClose={onClose}>
      <ChooseList
        shown={shown.map(item)}
        rest={wallets.filter((w) => !shown.includes(w)).map(item)}
        least={1}
        most={MOST_WALLETS}
        note={t('mobile.widgets.wallets_most', {n: MOST_WALLETS})}
        onAdd={(a) => set(group, [...shown.map((w) => w.address), a])}
        onChange={(as) => set(group, as)}
      />
    </FormSheet>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16},
    wallet: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 60, paddingVertical: 14},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    who: {flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1},
    name: {color: c.text, fontSize: 16, fontWeight: '600', flexShrink: 1},
    send: {marginLeft: 2},
    total: {color: c.text, fontSize: 17, fontWeight: '700'},
    pressed: {opacity: 0.6},
  });
