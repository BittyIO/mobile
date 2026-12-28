import {Alert} from 'react-native';
import {confirmDeleteKey, sure, type T} from '@/components/delete-key';
import {showToast} from '@/components/Toast';
import {eachWallet, phraseOf, useVaults} from '@/core/vault-store';
import {ownGroupOf, userKind} from '@/core/wallet-groups';
import {importedKeys, revealMnemonic} from '@/wallet/keyring';
import {useWallet} from '@/wallet/store';

/**
 * Delete a seed phrase from this phone, with every wallet of it: after a warning, a second one if `twice`, and
 * Face ID — whoever holds an unlocked phone should not be able to throw a phrase away. The last phrase takes
 * the wallet with it and the app starts over by itself; else `onDeleted` runs once it is gone.
 */
export function confirmDeletePhrase(id: string, name: string, t: T, onDeleted: () => void, twice = false): void {
  const {vaults} = useVaults.getState();
  // Nothing else on the phone holds a vault: the wallet goes with it.
  const last = !vaults.some((v) => !v.watch && (v.imported || phraseOf(v) !== id)) && !importedKeys().length;
  const count = vaults.filter((v) => !v.imported && phraseOf(v) === id).length;
  const go = async () => {
    if (!(await revealMnemonic(id).catch(() => null))) return;
    try {
      await useWallet.getState().removePhrase(id);
    } catch (e) {
      Alert.alert(t('vault.failed'), String((e as Error)?.message ?? e));
      return;
    }
    showToast('success', t('mobile.phrases.deleted'));
    if (!last) onDeleted();
  };
  Alert.alert(
    t('mobile.phrases.delete_title', {name}),
    last ? t('mobile.phrases.delete_last_body') : t('mobile.phrases.delete_body', {count}),
    [
      {text: t('common.cancel'), style: 'cancel'},
      {text: t('mobile.phrases.delete_confirm'), style: 'destructive', onPress: () => (twice ? sure(t, go) : void go())},
    ],
  );
}

/**
 * Whether the user `id` can be taken off this phone. A phrase or a key always can, the app starting over after
 * the last; a multisig or a watched address only while something else is left to show.
 */
export function canDeleteWallet(id: string): boolean {
  const kind = userKind(id);
  if (kind === 'phrase' || kind === 'key') return true;
  const {vaults} = useVaults.getState();
  return eachWallet(vaults).some((v) => !v.hidden && ownGroupOf(v, vaults) !== id);
}

/**
 * Wallet details › Delete wallet: confirmed twice, whatever the wallet is. A seed phrase or an imported key goes
 * with all it signs for, behind Face ID; a multisig or a watched address is only taken off the list. A wallet
 * that was added to this one and is no part of it stays on the phone, by itself.
 */
export function confirmDeleteWallet(id: string, name: string, t: T, onDeleted: () => void): void {
  const kind = userKind(id);
  if (kind === 'phrase') return confirmDeletePhrase(id, name, t, onDeleted, true);
  const key = kind === 'key' ? importedKeys().find((k) => `key:${k.toLowerCase()}` === id) : undefined;
  if (key) return void confirmDeleteKey(key, t, onDeleted, true);
  const go = () => {
    const all = useVaults.getState().vaults;
    for (const v of all.filter((x) => ownGroupOf(x, all) === id)) useVaults.getState().remove(v.index);
    useWallet.getState().selectVault(useVaults.getState().activeIndex);
    showToast('success', t('mobile.phrases.wallet_deleted'));
    onDeleted();
  };
  Alert.alert(t('mobile.phrases.delete_title', {name}), t('mobile.watch.remove_body'), [
    {text: t('common.cancel'), style: 'cancel'},
    {text: t('mobile.phrases.delete_confirm'), style: 'destructive', onPress: () => sure(t, go, false)},
  ]);
}
