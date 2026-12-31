import {vaultAddressOf} from '@/core/active-vault';
import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {receivePlaces} from '@/core/receive-places';
import {useVaults, vaultLabel, type VaultRef} from '@/core/vault-store';
import {useHomeView} from '@/core/home-view';
import {useT} from '@/i18n';
import type {GuardSource} from './all-guards';
import {useGivenAway, useWatchOnly} from './watch-only';
import {useSmartOnes} from './watched-smart';

export type GuardedWallet = {entry: VaultRef; name: string; sources: GuardSource[]};

/** The smart accounts Home is of (core/home-view), each with where its Guard is read, on the networks Home is on. None in wallet mode, nor a watched address that is no smart wallet. */
export function useGuardedWallets(): GuardedWallet[] {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const normal = useWalletMode(network);
  const wallets = useHomeView(false).accounts;
  const vaults = useVaults((s) => s.vaults);
  const entries = useSmartOnes(normal ? [] : wallets.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []));
  useWatchOnly(entries, networks); // reads who owns them
  const givenAway = useGivenAway();
  return entries.map((entry) => ({
    entry,
    name: vaultLabel(entry, (n) => t('mobile.app.vault_n', {n})),
    sources: receivePlaces(entry, networks, vaultAddressOf, givenAway).map((p) => ({network: p.network, address: p.address as GuardSource['address']})),
  }));
}
