import React, {useEffect, useState} from 'react';
import {useWindowDimensions, View} from 'react-native';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import {VaultSwitcher, WalletButton} from '@/components/VaultSwitcher';
import {WalletsSheet, walletToFront} from '@/components/WalletsSheet';
import {useWalletMode} from '@/core/account-mode';
import {keepSendsFrom} from '@/core/home-view';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {usePageWallets} from '@/core/page-wallets';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {useEarnTogether} from '@/vault/earn-menus';
import {useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';

/**
 * The top right of the Trade and Bridge pages (Earn's is {EarnWallet}): the wallet it is for, which opens the list of them, a lone one too. An asset's own page (`pair`) keeps the
 * wallet it was opened for until another is chosen; `beside`: what the rest of the bar takes, where that is more than half.
 * `onAll`, on Trade: it can be of all the wallet's accounts together too, which it is where `all`.
 */
export function PageWallet({pair, beside, all, onAll}: {pair?: boolean; beside?: number; all?: boolean; onAll?: (all: boolean) => void}) {
  const {t} = useT();
  const w = useTabWallet(!pair);
  const together = useEarnTogether(all) && !!onAll;
  const {width} = useWindowDimensions();
  const rest = beside ?? width / 2;
  return (
    <>
      {/* As wide whatever is chosen, against the edge, as Earn's. */}
      <View style={{width: width - rest, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end'}} pointerEvents="box-none">
        {together ? <WalletButton beside={rest} onPress={w.onWallet} /> : <VaultSwitcher beside={rest} onWallet={w.onWallet} />}
      </View>
      <WalletsSheet
        visible={w.open}
        title={t('mobile.account.choose_wallet')}
        only={w.only}
        every={!!onAll && w.only.length > 1}
        selected={together ? 'all' : w.selected}
        stay={pair}
        onEvery={() => onAll?.(true)}
        onFront={() => onAll?.(false)}
        onClose={w.close}
      />
    </>
  );
}

/**
 * Earn's: of one account, or of all the wallet's together (`all`), which is then what it says. `title`: at the left of a position's
 * own page, in place of its title, on the network that is of; the account it was opened for stays, one only watched too.
 */
export function EarnWallet({all, beside, title, onAll}: {all?: boolean; beside: number; title?: boolean; onAll: (all: boolean) => void}) {
  const {t} = useT();
  const w = useTabWallet(!title);
  const together = useEarnTogether(all);
  const {width} = useWindowDimensions();
  return (
    <>
      {/* Always as wide, against the edge: iOS centres what is in a bar's item as it changes size, and it was seen to move at each choice. */}
      <View style={{width: width - beside, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: title ? 'flex-start' : 'flex-end'}} pointerEvents="box-none">
        {together ? <WalletButton beside={beside} onPress={w.onWallet} /> : <VaultSwitcher beside={beside} home={!title} onWallet={w.onWallet} />}
      </View>
      <WalletsSheet
        visible={w.open}
        title={t('mobile.account.choose_wallet')}
        only={w.only}
        every={w.only.length > 1}
        stay={title}
        selected={together ? 'all' : w.selected}
        onEvery={() => onAll(true)}
        onFront={() => onAll(false)}
        onClose={w.close}
      />
    </>
  );
}

/** Send's: the account it is from, always one, never one this phone can only watch where there is another. */
export function SendWallet({beside}: {beside: number}) {
  const {t} = useT();
  const w = useTabWallet(true, true);
  const {width} = useWindowDimensions();
  return (
    <>
      {/* As wide whatever is chosen, against the edge, as Earn's. */}
      <View style={{width: width - beside, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end'}} pointerEvents="box-none">
        <VaultSwitcher beside={beside} home onWallet={w.onWallet} />
      </View>
      <WalletsSheet visible={w.open} title={t('mobile.account.choose_wallet')} only={w.only} selected={w.selected} onFront={keepSendsFrom} onClose={w.close} />
    </>
  );
}

const NONE: VaultRef[] = [];

/** The wallets such a page can be for, and the one it is. `follow`: with one in front that cannot be, the first that can. `sends`: only those that can send, if any. */
function useTabWallet(follow: boolean, sends = false) {
  const focused = useIsFocused();
  const nav = useNavigation();
  const network = useNetwork((s) => s.network);
  const normal = useWalletMode(network);
  const its = usePageWallets();
  const vaults = useVaults((s) => s.vaults);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const watched = useWatchOnly(sends && !normal ? its.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []) : NONE, networks);
  const able = its.filter((w) => !watched.has(w.index));
  const offered = able.length ? able : its;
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
