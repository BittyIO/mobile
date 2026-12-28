import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';
import {groupOfWallet, userKind} from '@/core/group-rule';
import {sameWalletAs, useVaults} from '@/core/vault-store';

/**
 * What each account that is no seed phrase was named on its details page, by its id (core/group-rule). A
 * phrase keeps its own (wallet/keyring `renamePhrase`). Never a wallet's name: those are given on Wallets,
 * and changing either leaves the other as it is.
 */
const store = new MMKV({id: 'bitty.user-names'});
const STARTED = 'started';
const saved = () => store.getAllKeys().filter((id) => id !== STARTED);
const load = (): Record<string, string> => Object.fromEntries(saved().map((id) => [id, store.getString(id) ?? '']));

// An account went by its wallet's name before it had one of its own: it starts with that one, once.
// Not through core/wallet-groups: that loads the wallet store, which loads this.
if (!store.getBoolean(STARTED)) {
  const {vaults} = useVaults.getState();
  for (const v of vaults) {
    const id = groupOfWallet(sameWalletAs(v.index, vaults));
    if (v.name && userKind(id) !== 'phrase' && !store.getString(id)) store.set(id, v.name);
  }
  store.set(STARTED, true);
}

export const useUserNames = create<{of: Record<string, string>; set: (id: string, name: string) => void}>((set) => ({
  of: load(),
  set: (id, name) => {
    if (name.trim()) store.set(id, name.trim());
    else store.delete(id);
    set({of: load()});
  },
}));

/** Only the names of `ids` stay: those of a deleted key or wallet go. */
export function keepNamesOf(ids: string[]): void {
  const gone = saved().filter((id) => !ids.includes(id));
  if (!gone.length) return;
  for (const id of gone) store.delete(id);
  useUserNames.setState({of: load()});
}
