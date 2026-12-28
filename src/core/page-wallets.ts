import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {useVaults} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {toChoose} from '@/core/watch-rule';

/** The wallets of the account in front that Earn, Trade and Bridge can be of, as {toChoose} has it. */
export function usePageWallets(): ReturnType<typeof useGroupWallets> {
  const normal = useWalletMode(useNetwork((s) => s.network));
  const wallets = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  return toChoose(wallets.map((w) => ({...w, watch: !normal && !!vaults.find((v) => v.index === w.index)?.watch})));
}
