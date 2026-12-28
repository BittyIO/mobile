import React, {useRef, useState} from 'react';
import {Platform} from 'react-native';
import {PickerSheet, type PickerItem} from '@/components/AssetPicker';
import {ImportedSheet} from '@/components/ImportedSheet';
import {SettingsIcon, type SettingsIconName} from '@/components/SettingsIcon';
import {isTronNetwork} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {navigationRef} from '@/core/open-link';
import {useVaults} from '@/core/vault-store';
import {importedElsewhere, userKind} from '@/core/wallet-groups';
import {useT} from '@/i18n';

/**
 * Every way to get another account, in a sheet: a seed phrase, new or from elsewhere, a private key, a multisig,
 * an address to watch, or a hardware wallet. From the plus beside Choose account.
 *
 * `into`, from the plus on an account's details ({NewWalletButton}): a wallet for that account, so no other seed
 * phrases, and on a seed phrase's own its next wallet first; then, where there is any, one the phone already has
 * in another account ({ImportedSheet}). Each opens its own page
 * once the sheet has left the screen, after `onLeave`.
 */
export function AddAccountSheet({visible, into, onClose, onLeave}: {visible: boolean; into?: string; onClose: () => void; onLeave?: () => void}) {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  // Tron has no multisigs.
  const evm = !isTronNetwork(network);

  const nav = navigationRef;
  const vaults = useVaults((s) => s.vaults);
  const [moving, setMoving] = useState(false);
  const movable = !!into && importedElsewhere(into, vaults).length > 0;
  const row = (key: string, icon: SettingsIconName, label: string, go: () => void, sub?: string): PickerItem & {go: () => void} => ({key, label, sub, icon: <SettingsIcon name={icon} size={36} />, go});
  const items = [
    ...(into
      ? userKind(into) === 'phrase'
        ? [row('next', 'newKey', t('mobile.walleticon.next'), () => nav.navigate('NewWallet', {group: into}), t('mobile.walleticon.next_sub'))]
        : []
      : [
          row('create', 'newKey', t('mobile.phrases.create'), () => nav.navigate('AddRecoveryPhrase', {mode: 'create', toTop: true})),
          row('import', 'importPhrase', t('mobile.phrases.import'), () => nav.navigate('AddRecoveryPhrase', {mode: 'import', toTop: true})),
        ]),
    ...(movable ? [row('imported', 'wallet', t('mobile.walleticon.from_imported'), () => setMoving(true))] : []),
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

  const picked = useRef<(() => void) | null>(null);
  return (
    <>
    <PickerSheet
      visible={visible}
      title={t(into ? 'mobile.account.add_wallet' : 'mobile.account.add_account')}
      items={items}
      onSelect={(key) => {
        picked.current = items.find((x) => x.key === key)?.go ?? null;
      }}
      onClose={onClose}
      onClosed={() => {
        const go = picked.current;
        picked.current = null;
        if (!go || !nav.isReady()) return;
        onLeave?.();
        go();
      }}
    />
    {into ? <ImportedSheet into={into} visible={moving} onClose={() => setMoving(false)} /> : null}
    </>
  );
}
