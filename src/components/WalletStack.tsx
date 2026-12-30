import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {WalletIcon} from '@/components/WalletIcon';
import type {VaultRef} from '@/core/vault-store';
import {useColors} from '@/theme';

/** The most icons drawn; the number beside them says how many there are. */
const MOST = 3;
/** Counted up to here; more is "10+". */
const COUNTED = 10;
const SIZE = 20;

/** An account's wallets in short: their icons one over the next, and how many they are. `on`: the colour behind them, whose ring parts one from the next. */
export function WalletStack({wallets, on}: {wallets: Pick<VaultRef, 'index' | 'icon'>[]; on: string}) {
  const c = useColors();
  return (
    <View style={styles.row}>
      {wallets.slice(0, MOST).map((w, i) => (
        <View key={w.index} style={[styles.icon, {borderColor: on, backgroundColor: on}, i > 0 && styles.over]}>
          <WalletIcon icon={w.icon} of={w.index} size={SIZE} />
        </View>
      ))}
      <Text style={[styles.count, {color: c.subtext}, wallets.length > 0 && styles.after]}>{wallets.length > COUNTED ? `${COUNTED}+` : wallets.length}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center'},
  icon: {borderRadius: SIZE, borderWidth: 1.5},
  over: {marginLeft: -10},
  count: {fontSize: 14, fontWeight: '600'},
  after: {marginLeft: 4},
});
