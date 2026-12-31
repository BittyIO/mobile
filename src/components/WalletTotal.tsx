import React, {useMemo} from 'react';
import {Text, type StyleProp, type TextStyle} from 'react-native';
import type {Address} from 'viem';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {useNetwork} from '@/core/network-store';
import {HIDE_BALANCES, useFlag} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {walletsOf} from '@/core/wallet-groups';
import {useHeldTotal} from '@/vault/all-holdings';

/** Each account of `list` with an address, as the totals ask for them. */
export const heldBy = (list: VaultRef[], vaults: VaultRef[]): {index: number; address: Address}[] =>
  list.flatMap((v) => {
    const at = walletKeyOf(v.index, vaults);
    return at.startsWith('0x') ? [{index: v.index, address: at as Address}] : [];
  });

/** What a wallet's accounts hold together, as last read, or dots with balances hidden; nothing until it is known. Reads nothing itself (AccountDrawer does). */
export function WalletTotal({group, style}: {group: string; style: StyleProp<TextStyle>}) {
  const vaults = useVaults((s) => s.vaults);
  const accounts = useMemo(() => heldBy(walletsOf(group, vaults), vaults), [group, vaults]);
  return <Held accounts={accounts} style={style} />;
}

/** The same of one account. */
export function AccountTotal({index, address, style}: {index: number; address: Address; style: StyleProp<TextStyle>}) {
  const accounts = useMemo(() => [{index, address}], [index, address]);
  return <Held accounts={accounts} style={style} />;
}

function Held({accounts, style}: {accounts: {index: number; address: Address}[]; style: StyleProp<TextStyle>}) {
  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const total = useHeldTotal(accounts, useShowsAll() ? every : [network]);
  const masked = useFlag(HIDE_BALANCES);
  if (total == null) return null;
  return (
    <Text style={style} numberOfLines={1}>
      {masked ? '••••••' : fmtValue(total)}
    </Text>
  );
}
