import React, {useLayoutEffect, useRef, useState} from 'react';
import {Pressable, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {AddAccountSheet} from '@/components/AddAccountSheet';
import {PickerSheet, type PickerItem} from '@/components/AssetPicker';
import {canDeleteWallet, confirmDeleteWallet} from '@/components/delete-wallet';
import {hiddenIn} from '@/components/hidden-groups';
import {SettingsIcon, type SettingsIconName} from '@/components/SettingsIcon';
import {MoreIcon} from '@/components/TradeMenu';
import {useHiddenWallets, useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useVaults} from '@/core/vault-store';
import {walletRows} from '@/core/wallet-groups';
import {usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/**
 * Wallet details, the ⋯ at the top right, for wallet `group`: finding one of its accounts (`onFind`, with several); another account in it, which asks which way first (AddAccountSheet); its
 * hidden ones, once it has any (on a seed phrase's, also those of a wallet with nothing else to show, see {hiddenIn}); and, apart from
 * those, deleting it, confirmed twice.
 *
 * It puts the ⋯ in the page's header and draws only the sheets, which stay in the page: a modal does not
 * belong in the native header.
 */
export function WalletMenu({group, name, onFind}: {group: string; name: string; onFind?: () => void}) {
  const {t} = useT();
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Pressable
          style={({pressed}) => [styles.more, pressed && styles.pressed]}
          onPress={() => setOpen(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('mobile.widgets.more')}>
          <MoreIcon color={c.accent} />
        </Pressable>
      ),
    });
  }, [nav, c, t]);

  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const normal = useWalletMode(useNetwork((s) => s.network));
  usePhrasesVersion();
  const its = hiddenIn(group, vaults);
  const some = normal ? walletRows(vaults, hidden, 'hidden').some((r) => its(r.entry)) : vaults.some((v) => v.hidden && its(v));

  const row = (key: string, icon: SettingsIconName, label: string, go: () => void): PickerItem & {go: () => void} => ({key, label, icon: <SettingsIcon name={icon} size={36} />, go});
  const items = [
    ...(onFind ? [row('find', 'find', t('mobile.account.find_account'), onFind)] : []),
    row('add', 'add', t('mobile.account.add_wallet'), () => setAdding(true)),
    ...(some ? [row('hidden', 'hidden', t('mobile.vaults.hidden_wallets'), () => nav.navigate(normal ? 'HiddenWallets' : 'RemovedVaults', {group}))] : []),
  ];
  const last = canDeleteWallet(group)
    ? [{...row('delete', 'delete', t('mobile.phrases.delete_wallet'), () => confirmDeleteWallet(group, name, t, () => nav.canGoBack() && nav.goBack())), danger: true}]
    : [];

  // Once the sheet has gone: what it leads to is a page, another sheet or a dialog.
  const then = useRef<(() => void) | null>(null);
  return (
    <>
      <PickerSheet
        visible={open}
        title={name}
        items={items}
        more={last}
        onSelect={(key) => {
          then.current = [...items, ...last].find((i) => i.key === key)?.go ?? null;
        }}
        onClose={() => setOpen(false)}
        onClosed={() => {
          const go = then.current;
          then.current = null;
          go?.();
        }}
      />
      <AddAccountSheet visible={adding} into={group} onClose={() => setAdding(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  more: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.6},
});
