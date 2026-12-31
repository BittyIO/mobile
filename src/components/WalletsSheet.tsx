import React, {useRef} from 'react';
import {AccountPicker} from '@/components/AccountPicker';
import {PhraseAvatar} from '@/components/PhraseAvatar';
import {QuorumMark} from '@/components/QuorumMark';
import {WalletIcon} from '@/components/WalletIcon';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {getFlag, HIDE_BALANCES} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {useGroup, useGroupWallets} from '@/core/wallet-groups';
import {pickWallet} from '@/screens/WalletListScreen';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useWatchOnly} from '@/vault/watch-only';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';

const ALL = 'all';
type Listed = ReturnType<typeof useGroupWallets>[number];

/** Put a wallet of the account in front, if it is not. */
export function walletToFront(w: Listed, normal: boolean): void {
  const {vaults, activeIndex} = useVaults.getState();
  if (walletKeyOf(activeIndex, vaults) === walletKeyOf(w.index, vaults)) return;
  if (normal) pickWallet(w.address, w.index);
  else useWallet.getState().selectVault(w.index);
}

/** The wallets of the account in front, or `only` those of them, each with a multisig's "2/3" and what it holds. The one chosen comes in front, then `onChosen`, the sheet gone.
 * `stay`: on the network the app is on, not the one that wallet was last on. `every`: All accounts, first, with what they hold together; `onEvery` when it is chosen. */
export function WalletsSheet({visible, title, only, selected, stay, every: together, onEvery, onFront, onChosen, onClose}: {visible: boolean; title: string; only?: number[]; selected?: number | 'all'; stay?: boolean; every?: boolean; onEvery?: () => void; /** Once the one chosen is in front. */ onFront?: () => void; onChosen?: () => void; onClose: () => void}) {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const normal = useWalletMode(network);
  const all = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  // Read as this opens, where Home, under it, has not: on one account it reads that one only.
  const holdings = useWalletsHoldings(all, networks, visible);
  const chosen = useRef(false);
  // From the first time it is opened, so nothing leaves the rows as the sheet slides away.
  const opened = useRef(false);
  if (visible) opened.current = true;
  const entries = opened.current && !normal ? all.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []) : [];
  // Reads who owns each, which the quorum goes by.
  useWatchOnly(entries, networks);
  const quorums = useSharedQuorum(entries, networks, opened.current);
  const group = useGroup();
  const shownTotal = (total: number | null) => (visible && getFlag(HIDE_BALANCES) ? '••••••' : total == null ? undefined : fmtValue(total));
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
        value: shownTotal(total),
      },
    ];
  });
  const first = together ? [{key: ALL, label: t('mobile.account.all_accounts'), icon: <PhraseAvatar group={group} size={32} />, value: shownTotal(holdings.ready && holdings.known ? holdings.total : null)}] : [];
  return (
    <AccountPicker
      totals
      visible={visible}
      title={title}
      // All accounts in a card of its own, over them.
      first={first}
      items={items}
      selected={selected == null ? undefined : String(selected)}
      onSelect={(key) => {
        // While the sheet slides away, a beat in, as below.
        if (key === ALL) return void setTimeout(() => onEvery?.(), 50);
        const w = all.find((x) => String(x.index) === key);
        if (!w) return;
        chosen.current = true;
        // While the sheet slides away, a beat in; what it leads to after it has gone.
        setTimeout(() => {
          // In front first: Home would be of the one before it for a moment.
          walletToFront(w, normal);
          onFront?.();
          if (stay) actOn(network);
        }, 50);
      }}
      onClose={onClose}
      onClosed={() => {
        const go = chosen.current;
        chosen.current = false;
        if (go) onChosen?.();
      }}
    />
  );
}
