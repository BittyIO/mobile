import {Alert} from 'react-native';
import {showToast} from '@/components/Toast';
import {nextInFront} from '@/core/home-view';
import {useVaults, vaultLabel, type VaultRef} from '@/core/vault-store';
import type {useT} from '@/i18n';
import {multisigsOwnedBy} from '@/vault/safe-owners';
import {importedKeys, unlockImported} from '@/wallet/keyring';
import {useWallet} from '@/wallet/store';

/** Whether imported key `key` is what this phone signs for `v` with. */
export const signedBy = (v: VaultRef, key: string): boolean => !!v.imported && (v.signer ?? v.owner)?.toLowerCase() === key.toLowerCase();

export type T = ReturnType<typeof useT>['t'];

/** The second of two confirmations. `secret`: what is deleted is the only thing that opens the money. */
export const sure = (t: T, go: () => void, secret = true): void =>
  Alert.alert(t('mobile.phrases.delete_sure'), secret ? t('mobile.phrases.delete_sure_body') : undefined, [
    {text: t('common.cancel'), style: 'cancel'},
    {text: t('mobile.phrases.delete_wallet'), style: 'destructive', onPress: go},
  ]);

/** Multisigs by the names the lists give them. */
export const multisigNames = (refs: VaultRef[], t: T): string =>
  refs.map((v) => vaultLabel(v, (n) => t('mobile.app.vault_n', {n}), useVaults.getState().vaults)).join(', ');

/**
 * Delete an imported private key from this phone, with every wallet it signs for: after a warning
 * that says how many, and which multisigs it is another owner of (read from the chain first), and
 * Face ID, since only the key itself brings them back. `onDeleted` runs once it is gone, except when
 * it was the last thing on the phone: the app then starts over by itself. `twice`: asked a second time.
 */
export async function confirmDeleteKey(key: `0x${string}`, t: T, onDeleted: () => void, twice = false): Promise<void> {
  const {owned, unknown} = await multisigsOwnedBy(key);
  const {vaults} = useVaults.getState();
  const last = !vaults.some((v) => !v.watch && !signedBy(v, key)) && !importedKeys().some((k) => k.toLowerCase() !== key.toLowerCase());
  const count = vaults.filter((v) => signedBy(v, key)).length;
  const names = multisigNames(owned, t);
  const body = [
    last ? t('mobile.phrases.key_delete_last_body') : count ? t('mobile.phrases.key_delete_body', {count}) : null,
    names ? t('mobile.phrases.key_delete_owner_body', {names}) : null,
    unknown ? t('mobile.phrases.key_delete_unchecked_body') : null,
  ].filter(Boolean);
  const go = async () => {
    if (!(await unlockImported(key).catch(() => null))) return;
    const next = nextInFront((v) => signedBy(v, key));
    try {
      await useWallet.getState().removeKey(key);
      if (next != null) useWallet.getState().selectVault(next);
    } catch (e) {
      Alert.alert(t('vault.failed'), String((e as Error)?.message ?? e));
      return;
    }
    showToast('success', t('mobile.phrases.key_deleted'));
    if (!last) onDeleted();
  };
  Alert.alert(t('mobile.phrases.key_delete_title'), body.join('\n\n') || t('mobile.phrases.key_delete_unused_body'), [
    {text: t('common.cancel'), style: 'cancel'},
    {
      text: t('mobile.phrases.delete_confirm'),
      style: 'destructive',
      onPress: () => (twice ? sure(t, go) : void go()),
    },
  ]);
}
