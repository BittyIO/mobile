import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {ActionIcon} from '@/components/ActionIcon';
import {walletToFront} from '@/components/WalletsSheet';
import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {multisigEntryOf, useVaults} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/** The top right of Home: the activity of the wallet in front, of all its accounts. A lone multisig's own page, which has what its owners still have to sign. */
export function ActivityButton() {
  const {t} = useT();
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const normal = useWalletMode(useNetwork((s) => s.network));
  const wallets = useGroupWallets(normal);
  const open = () => {
    if (wallets.length !== 1 || !multisigEntryOf(wallets[0].index, useVaults.getState().vaults)) return nav.navigate('AccountActivity');
    walletToFront(wallets[0], normal);
    nav.navigate('Transactions');
  };
  return (
    <Pressable onPress={open} style={({pressed}) => [styles.button, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('mobile.widgets.activity')}>
      <ActionIcon name="history" color={c.text} size={24} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.6},
});
