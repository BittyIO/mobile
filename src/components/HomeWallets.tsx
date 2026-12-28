import React, {useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {QuorumMark} from '@/components/QuorumMark';
import {WalletsSheet} from '@/components/WalletsSheet';
import {WalletStack} from '@/components/WalletStack';
import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks} from '@/core/network-view';
import {useVaults} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {useT} from '@/i18n';
import {useColors} from '@/theme';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useWatchOnly} from '@/vault/watch-only';

/**
 * After the account's name at the top left of Home: its wallets, their icons one over the next, and how many they are.
 * Opens a sheet of them all; the one chosen opens its page. With only one, the account's name says it all, but
 * for a multisig's "2/3" ({LoneQuorum}).
 */
export function HomeWallets() {
  const {t} = useT();
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const wallets = useGroupWallets(useWalletMode(useNetwork((s) => s.network)));
  const vaults = useVaults((s) => s.vaults);
  const [open, setOpen] = useState(false);
  if (wallets.length < 2) return wallets[0] ? <LoneQuorum index={wallets[0].index} /> : null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={({pressed}) => [styles.button, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${t('mobile.widgets.action_wallets')}: ${wallets.length}`}>
        <WalletStack wallets={wallets.map((w) => ({index: w.index, icon: vaults.find((v) => v.index === w.index)?.icon}))} on={c.bg} />
      </Pressable>
      <WalletsSheet visible={open} title={t('mobile.widgets.action_wallets')} onChosen={() => nav.navigate('WalletHome')} onClose={() => setOpen(false)} />
    </>
  );
}

/** How many owners of the account's one wallet must sign, of how many, where it is a multisig: the same on every network. */
function LoneQuorum({index}: {index: number}) {
  const every = useAllNetworks();
  const entry = useVaults((s) => s.vaults.find((v) => v.index === index));
  const its = entry ? [entry] : [];
  // Reads who owns it on each, which the quorum goes by.
  useWatchOnly(its, every);
  return <QuorumMark of={useSharedQuorum(its, every, true).get(index)} />;
}

const styles = StyleSheet.create({
  button: {flexDirection: 'row', alignItems: 'center', height: 44, paddingHorizontal: 4},
  pressed: {opacity: 0.6},
});
