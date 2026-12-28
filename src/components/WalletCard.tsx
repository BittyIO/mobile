import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {MoreIcon} from '@/components/TradeMenu';
import {useColors} from '@/theme';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useGeneralWallet, useHiddenWallets, useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useVaults} from '@/core/vault-store';
import {walletRows} from '@/core/wallet-groups';
import {hiddenIn} from '@/components/hidden-groups';
import {usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';

/** The ⋯ at the right of a wallet's card on Choose wallet: opens its details (WalletDetailScreen). */
export function WalletMore({onPress, name}: {onPress: () => void; name: string}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({pressed}) => [styles.more, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.walletdetail.title')}: ${name}`}>
      <MoreIcon color={c.subtext} />
    </Pressable>
  );
}

/** lucide Pin, after the name of a wallet kept at the top of its list. */
export function PinMark() {
  const {t} = useT();
  const c = useColors();
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" accessibilityLabel={t('mobile.walletdetail.pin')}>
      <Path
        d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
        stroke={c.subtext}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

/**
 * Account details, last: Hidden wallets, once the account has one to bring back. On a seed phrase's, also those
 * of an account with nothing else to show, which the drawer leaves out (see {hiddenIn}).
 */
export function HiddenWalletsLink({group}: {group: string}) {
  const {t} = useT();
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const wallet = useWalletMode(useNetwork((s) => s.network));
  const general = useGeneralWallet((s) => s.enabled);
  usePhrasesVersion();
  const its = hiddenIn(group, vaults);
  const walletsHidden = walletRows(vaults, hidden, 'hidden').some((r) => its(r.entry));
  const link = (title: string, to: 'RemovedVaults' | 'HiddenWallets') => (
    <Pressable onPress={() => nav.navigate(to, {group})} hitSlop={8} style={({pressed}) => [{alignSelf: 'center', padding: 8}, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={{color: c.subtext, fontSize: 15, fontWeight: '600'}}>{title}</Text>
    </Pressable>
  );
  const name = t('mobile.vaults.hidden_wallets');
  if (wallet) return walletsHidden ? link(name, 'HiddenWallets') : null;
  return (
    <>
      {vaults.some((v) => v.hidden && its(v)) ? link(name, 'RemovedVaults') : null}
      {/* With every normal wallet hidden there is no switching to their list, so they are offered here too. */}
      {general && walletsHidden && !walletRows(vaults, hidden, 'shown').length ? link(`${name} · ${t('mobile.account.wallet')}`, 'HiddenWallets') : null}
    </>
  );
}

const styles = StyleSheet.create({
  more: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: -8},
  pressed: {opacity: 0.6},
});
