import React, {useRef} from 'react';
import {Platform} from 'react-native';
import {PickerSheet, type PickerItem} from '@/components/AssetPicker';
import {SettingsIcon, type SettingsIconName} from '@/components/SettingsIcon';
import {isTronNetwork} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {navigationRef} from '@/core/open-link';
import {useVaults} from '@/core/vault-store';
import {importedElsewhere, importedInside, userKind} from '@/core/wallet-groups';
import {useT} from '@/i18n';

type Way = {key: string; icon: SettingsIconName; label: string; sub?: string; go: () => void};

/**
 * Every way to get another account, each opening its own page: a seed phrase, new or from elsewhere, a private key, a multisig,
 * an address to watch, or a hardware wallet; and, `second`, one of the imported accounts the phone has inside its wallets, to be a
 * wallet of its own.
 *
 * `into`: a wallet for that account, so no other seed phrases, and on a seed phrase's own its next wallet first; then, where there is
 * any, one the phone already has in another account.
 */
export function useAddWays(into?: string): {items: Way[]; second: Way[]} {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  // Tron has no multisigs.
  const evm = !isTronNetwork(network);

  const nav = navigationRef;
  const vaults = useVaults((s) => s.vaults);
  const row = (key: string, icon: SettingsIconName, label: string, go: () => void, sub?: string): Way => ({key, icon, label, sub, go});
  // Chosen on a page of its own (ImportedAccountsScreen).
  const imported = row('imported', 'wallet', t('mobile.walleticon.from_imported'), () => nav.navigate('ImportedAccounts', {into}));
  const items = [
    ...(into
      ? userKind(into) === 'phrase'
        ? [row('next', 'newKey', t('mobile.walleticon.next'), () => nav.navigate('NewWallet', {group: into}), t('mobile.walleticon.next_sub'))]
        : []
      : [
          row('create', 'newKey', t('mobile.phrases.create'), () => nav.navigate('AddRecoveryPhrase', {mode: 'create', toTop: true})),
          row('import', 'importPhrase', t('mobile.phrases.import'), () => nav.navigate('AddRecoveryPhrase', {mode: 'import', toTop: true})),
        ]),
    ...(into && importedElsewhere(into, vaults).length ? [imported] : []),
    row('key', 'importKey', t('mobile.phrases.import_key'), () => nav.navigate('ImportPrivateKey', {into})),
    ...(evm
      ? [
          row('safe', 'multisig', t('mobile.safe.create_button'), () => nav.navigate('AddSafeVault', {into})),
          row('safe-import', 'importMultisig', t('mobile.safemode.import'), () => nav.navigate('AddSafeVault', {existing: true, into})),
        ]
      : []),
    ...(evm ? [row('watch', 'watch', t('mobile.watch.title'), () => nav.navigate('WatchWallet', {into}))] : []),
    // Not finished: in a debug build on Android only, by cable.
    ...(!into && __DEV__ && Platform.OS === 'android' ? [row('hardware', 'wallet', t('mobile.hardware.title'), () => nav.navigate('HardwareWallets'), 'USB')] : []),
  ];

  return {items, second: !into && importedInside(vaults).length ? [imported] : []};
}

/** Those of the wallet `into`, in a sheet, from the ⋯ on its details ({WalletMenu}); the page comes once the sheet has left the screen. The drawer's are a page (AddWalletScreen). */
export function AddAccountSheet({visible, into, onClose}: {visible: boolean; into: string; onClose: () => void}) {
  const {t} = useT();
  const {items} = useAddWays(into);
  const picked = useRef<(() => void) | null>(null);
  return (
    <PickerSheet
      visible={visible}
      title={t('mobile.account.add_wallet')}
      items={items.map((w): PickerItem => ({key: w.key, label: w.label, sub: w.sub, icon: <SettingsIcon name={w.icon} size={36} />}))}
      tall
      onSelect={(key) => {
        picked.current = items.find((x) => x.key === key)?.go ?? null;
      }}
      onClose={onClose}
      onClosed={() => {
        const go = picked.current;
        picked.current = null;
        if (go && navigationRef.isReady()) go();
      }}
    />
  );
}
