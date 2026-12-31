import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {QrIcon} from '@/components/QrButton';
import {showAddress} from '@/components/ReceiveSheet';
import {useActiveAccount} from '@/core/account-mode';
import {shortAddress} from '@/core/format';
import {useNetwork} from '@/core/network-store';
import {useVaults, walletKeyOf} from '@/core/vault-store';
import {useT} from '@/i18n';
import {MONO, useColors, useStyles, type Colors} from '@/theme';

/** Under Home's total, where Home is of one account, the one in front: its address, which opens Receive, never copied here, where nothing says which network to send on. Its settings are on its details page (WalletDetailScreen). */
export function AccountRow({name}: {name: string}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const account = useActiveAccount(useNetwork((s) => s.network));
  const normal = account.kind === 'wallet';
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  if (!front) return null;
  const key = walletKeyOf(front.index, vaults);
  // One received on another network than the one in front has its address there.
  const address = account.address ?? (key.startsWith('0x') ? key : null);
  return (
    <View style={styles.row}>
      {address ? (
        <Pressable onPress={() => showAddress(normal ? {name, address} : {name, entry: front})} hitSlop={10} style={({pressed}) => [styles.address, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${t('vault.receive')}, ${address}`}>
          <Text style={styles.text}>{shortAddress(address)}</Text>
          <QrIcon color={c.subtext} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // Clear of the figure above it: the card's own 6 alone left the two reading as one block.
    row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6},
    address: {flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1},
    text: {color: c.subtext, fontSize: 13, fontFamily: MONO},
    pressed: {opacity: 0.6},
  });
