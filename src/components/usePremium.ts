import {useCallback, useEffect, useRef} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {useVaults} from '@/core/vault-store';
import {vaultAddressOf} from '@/core/active-vault';
import {
  loadOwnerPremium,
  loadPremium,
  premiumActive,
  requestPremiumPass,
  useOwnerPremium,
  usePremiumStatus,
  type OwnerPremium,
  type PremiumStatus,
} from '@/vault/premium';

/**
 * The vault's premium, read again whenever the screen comes into focus, and shared: a purchase on
 * the Premium page shows on Trade, Bridge and Earn without a reload.
 *
 * Premium is the owner's, not one vault's: bought on one network it reaches their vaults on the
 * others as a pass (vault 1.3.2+). So beside this vault's own run:
 *   - `on`: in force on THIS vault now, which is what its fees are charged at. False for the wallet.
 *   - `account`: the owner's premium, wherever it was bought; null when none is on.
 *   - `arriving`: on elsewhere, not yet here, and this vault takes a pass: Bitty's server brings it
 *     (asked from here, once a session).
 *   - `needsUpgrade`: on elsewhere, but this vault runs a release before passes, so it cannot
 *     arrive until the vault is upgraded.
 */
export function usePremium(
  vault: Address | null | undefined,
  network: Network,
): {status: PremiumStatus | null; on: boolean; account: OwnerPremium; arriving: boolean; needsUpgrade: boolean; reload: () => void} {
  const status = usePremiumStatus(vault, network);
  // The key the pass names: the owner of this vault, as the phone lists it.
  const owner = useVaults((s) => {
    if (!vault) return null;
    const ref = s.vaults.find((v) => !v.safe && !!v.owner && vaultAddressOf(v, network)?.toLowerCase() === vault.toLowerCase());
    return (ref?.owner as Address | undefined) ?? null;
  });
  const elsewhere = useOwnerPremium(owner, network) ?? null;
  const reload = useCallback(() => {
    if (!vault) return;
    Promise.all([loadPremium(vault, network), owner ? loadOwnerPremium(owner, network) : null])
      .then(([here, best]) => {
        if (owner && here.passes && premiumActive(best) && here.until < best!.until)
          requestPremiumPass(owner, best!.network).then((sent) => {
            // The relayer sends the pass after answering: read this vault again as it lands, so the
            // halved fee shows without leaving the page.
            if (sent) for (const ms of [15_000, 40_000, 90_000]) timers.current.push(setTimeout(() => loadPremium(vault, network).catch(() => {}), ms));
          });
      })
      .catch(() => {});
  }, [vault, network, owner]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useFocusEffect(reload);

  const on = premiumActive(status);
  const account: OwnerPremium =
    on && (!premiumActive(elsewhere) || status!.until >= elsewhere!.until)
      ? {since: status!.since, until: status!.until, network}
      : premiumActive(elsewhere)
        ? elsewhere
        : null;
  // On somewhere, and this vault has not got it yet.
  const behind = !!account && !on && !!vault;
  return {status, on, account, arriving: behind && !!status?.passes, needsUpgrade: behind && !!status && !status.passes, reload};
}
