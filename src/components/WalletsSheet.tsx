import React, {useRef} from 'react';
import {PickerSheet} from '@/components/AssetPicker';
import {QuorumMark} from '@/components/QuorumMark';
import {WalletIcon} from '@/components/WalletIcon';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {getFlag, HIDE_BALANCES} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {useGroupWallets} from '@/core/wallet-groups';
import {pickWallet} from '@/screens/WalletListScreen';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useWatchOnly} from '@/vault/watch-only';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';

type Listed = ReturnType<typeof useGroupWallets>[number];

/** Put a wallet of the account in front, if it is not. */
export function walletToFront(w: Listed, normal: boolean): void {
  const {vaults, activeIndex} = useVaults.getState();
  if (walletKeyOf(activeIndex, vaults) === walletKeyOf(w.index, vaults)) return;
  if (normal) pickWallet(w.address, w.index);
  else useWallet.getState().selectVault(w.index);
}

/** The wallets of the account in front, or `only` those of them, each with a multisig's "2/3" and what it holds. The one chosen comes in front, then `onChosen`, the sheet gone.
 * `stay`: on the network the app is on, not the one that wallet was last on. */
export function WalletsSheet({visible, title, only, selected, stay, onChosen, onClose}: {visible: boolean; title: string; only?: number[]; selected?: number; stay?: boolean; onChosen: () => void; onClose: () => void}) {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const normal = useWalletMode(network);
  const all = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  // Read by Home, under it: only looked at here.
  const holdings = useWalletsHoldings(all, networks, false);
  const chosen = useRef(false);
  // From the first time it is opened, so nothing leaves the rows as the sheet slides away.
  const opened = useRef(false);
  if (visible) opened.current = true;
  const entries = opened.current && !normal ? all.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []) : [];
  // Reads who owns each, which the quorum goes by.
  useWatchOnly(entries, networks);
  const quorums = useSharedQuorum(entries, networks, opened.current);
  const items = all.flatMap((w) => {
    const v = vaults.find((x) => x.index === w.index);
    if (!v || (only && !only.includes(w.index))) return [];
    const total = holdings.totalOf(w.index);
    return [
      {
        key: String(w.index),
        label: normal ? t('mobile.account.wallet_n', {n: walletNumber(v, vaults)}) : vaultLabel(v, (n) => t('mobile.app.vault_n', {n})),
        after: <QuorumMark of={quorums.get(w.index)} size={14} />,
        icon: <WalletIcon icon={v.icon} of={normal ? undefined : v.index} size={32} />,
        value: visible && getFlag(HIDE_BALANCES) ? '••••••' : total == null ? undefined : fmtValue(total),
      },
    ];
  });
  return (
    <PickerSheet
      visible={visible}
      title={title}
      items={items}
      selected={selected == null ? undefined : String(selected)}
      onSelect={(key) => {
        const w = all.find((x) => String(x.index) === key);
        if (!w) return;
        chosen.current = true;
        // While the sheet slides away, a beat in; what it leads to after it has gone.
        setTimeout(() => {
          walletToFront(w, normal);
          if (stay) actOn(network);
        }, 50);
      }}
      onClose={onClose}
      onClosed={() => {
        const go = chosen.current;
        chosen.current = false;
        if (go) onChosen();
      }}
    />
  );
}
