import React, {useEffect, useState} from 'react';
import {useIsFocused, useNavigation, useNavigationState} from '@react-navigation/native';
import {VaultSwitcher} from '@/components/VaultSwitcher';
import {WalletsSheet, walletToFront} from '@/components/WalletsSheet';
import {useWalletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {usePageWallets} from '@/core/page-wallets';
import {useVaults, walletKeyOf} from '@/core/vault-store';
import {useT} from '@/i18n';

/**
 * The top right of the Earn, Trade and Bridge pages: the wallet it is for, which opens the list of them, a lone one too. An asset's own page (`pair`) keeps the
 * wallet it was opened for until another is chosen; `beside`: what the rest of the bar takes, where that is more than half; inside a wallet's own page there is only that one.
 */
export function PageWallet({service, pair, beside}: {service: 'earn' | 'trade' | 'bridge'; pair?: boolean; beside?: number}) {
  const {t} = useT();
  const within = useNavigationState((s) => s.routes.some((r) => r.name === 'WalletHome'));
  const w = useTabWallet(!pair);
  return (
    <>
      <VaultSwitcher stack picker beside={beside} home={service === 'earn'} onWallet={within ? undefined : w.onWallet} />
      <WalletsSheet visible={w.open} title={t('mobile.account.choose_wallet')} only={w.only} selected={w.selected} stay={pair} onChosen={() => {}} onClose={w.close} />
    </>
  );
}

/** The wallets such a page can be for, and the one it is. `follow`: with one in front that cannot be, the first that can. */
function useTabWallet(follow: boolean) {
  const focused = useIsFocused();
  const nav = useNavigation();
  const normal = useWalletMode(useNetwork((s) => s.network));
  const offered = usePageWallets();
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.activeIndex);
  const [open, setOpen] = useState(false);
  const same = offered.find((w) => walletKeyOf(w.index, vaults) === walletKeyOf(front, vaults));
  // One in front that cannot be here gives way to the first that can.
  const first = follow && focused && !same ? offered[0] : undefined;
  useEffect(() => {
    if (first) walletToFront(first, normal);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first?.index, normal]);
  // An account with none has no such page.
  const none = follow && focused && !offered.length;
  useEffect(() => {
    if (none && nav.canGoBack()) nav.goBack();
  }, [none, nav]);
  return {
    open,
    close: () => setOpen(false),
    onWallet: offered.length ? () => setOpen(true) : undefined,
    only: offered.map((w) => w.index),
    selected: same?.index,
  };
}
