import {keepKindOn} from '@/core/account-mode';
import {networkOfWallet, useNetwork} from '@/core/network-store';
import {useVaults, walletKeyOf} from '@/core/vault-store';
import {walletsAre} from '@/core/wallet-settings';

/** Tells core/wallet-settings which wallets there are and which is in front. Loaded by App, for good. */
function follow(): void {
  const {vaults, activeIndex} = useVaults.getState();
  const changed = walletsAre(
    vaults.map((v) => ({key: walletKeyOf(v.index, vaults), was: `v${v.index}`})),
    walletKeyOf(activeIndex, vaults),
  );
  if (!changed) return;
  // The network it was last on.
  const next = networkOfWallet();
  if (next !== useNetwork.getState().network) {
    keepKindOn(next);
    useNetwork.getState().setNetwork(next);
  }
}

follow();
useVaults.subscribe((s, prev) => {
  if (s.vaults !== prev.vaults || s.activeIndex !== prev.activeIndex) follow();
});
