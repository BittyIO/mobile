import React, {useState} from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {QuorumMark} from '@/components/QuorumMark';
import {WalletIcon} from '@/components/WalletIcon';
import {WalletsSheet} from '@/components/WalletsSheet';
import {WalletStack} from '@/components/WalletStack';
import {WatchMark} from '@/components/WatchMark';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useHomeView} from '@/core/home-view';
import {useHomeOne} from '@/core/home-widgets';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks} from '@/core/network-view';
import {CHROME_SCALE} from '@/core/text-scale';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useT} from '@/i18n';
import {useColors} from '@/theme';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useOnlyWatched, useWatchOnly} from '@/vault/watch-only';

/**
 * At the top left of Home, after the wallet's name: its accounts, their icons one over the next, and how many they are. With Home on
 * one of them, that one instead, its icon and its name, and the wallet's name is not said (HomeTitle). Opens a sheet: All accounts, then
 * each, for Home to be of. With only one, the wallet's name says it all, but for a multisig's "2/3" ({LoneQuorum}).
 */
export function HomeWallets() {
  const {t} = useT();
  const c = useColors();
  const normal = useWalletMode(useNetwork((s) => s.network));
  const {accounts, all: wallets, one, group} = useHomeView(normal);
  const vaults = useVaults((s) => s.vaults);
  const setOne = useHomeOne((s) => s.set);
  const [open, setOpen] = useState(false);
  if (wallets.length < 2) return wallets[0] ? <LoneQuorum index={wallets[0].index} /> : null;
  const its = one ? vaults.find((v) => v.index === accounts[0].index) : undefined;
  const name = its && (normal ? t('mobile.account.wallet_n', {n: walletNumber(its, vaults)}) : vaultLabel(its, (n) => t('mobile.app.vault_n', {n})));
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={8}
        style={({pressed}) => [styles.button, its && styles.one, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${t('mobile.account.choose_wallet')}: ${name ?? t('mobile.account.all_accounts')}`}>
        {its ? (
          <>
            <WalletIcon icon={its.icon} of={normal ? undefined : its.index} size={30} />
            <Text style={[styles.name, {color: c.text}]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={CHROME_SCALE}>
              {name}
            </Text>
            <LoneQuorum index={its.index} watch />
          </>
        ) : (
          <WalletStack wallets={wallets.map((w) => ({index: w.index, icon: vaults.find((v) => v.index === w.index)?.icon}))} on={c.bg} />
        )}
      </Pressable>
      <WalletsSheet
        visible={open}
        title={t('mobile.account.choose_wallet')}
        every
        selected={one ? accounts[0].index : 'all'}
        onEvery={() => setOne(group, false)}
        onFront={() => setOne(group, true)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** How many owners of the account's one wallet must sign, of how many, where it is a multisig: the same on every network. `watch`: or that it is only watched, where its icon does not say so. */
function LoneQuorum({index, watch}: {index: number; watch?: boolean}) {
  const every = useAllNetworks();
  const entry = useVaults((s) => s.vaults.find((v) => v.index === index));
  const its = entry ? [entry] : [];
  // Reads who owns it on each, which the quorum goes by.
  const watched = useWatchOnly(its, every).has(index);
  const eye = useOnlyWatched(index);
  const quorum = useSharedQuorum(its, every, true).get(index);
  return (
    <>
      {watch && watched && !eye ? <WatchMark /> : null}
      <QuorumMark of={quorum} />
    </>
  );
}

const styles = StyleSheet.create({
  button: {flexDirection: 'row', alignItems: 'center', height: 44, paddingHorizontal: 4},
  one: {gap: 6, flexShrink: 1},
  name: {fontSize: 20, fontWeight: '500', flexShrink: 1},
  pressed: {opacity: 0.6},
});
