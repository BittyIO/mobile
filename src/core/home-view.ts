import {useMemo} from 'react';
import {create} from 'zustand';
import {accountWidgets, useHomeOne} from '@/core/home-widgets';
import {getPref, setPref} from '@/core/prefs';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {useWallet} from '@/wallet/store';
import {groupOf, useGroup, useGroupWallets, walletsOf} from '@/core/wallet-groups';

/** Another wallet is on its way to the front: Home shows none until the drawer it was chosen in has gone. */
export const useHomeWaits = create<{on: boolean}>(() => ({on: false}));

type Accounts = ReturnType<typeof useGroupWallets>;

/**
 * What Home is of: all the accounts of the wallet in front or, chosen in the sheet at its top left, the one in front alone.
 * The one in front, so an account changed on Trade is the one Home is of after it. `id`: whose widgets it has, each choice its own;
 * a wallet with only one account has no choice, and the wallet's.
 */
export function useHomeView(normal: boolean): {accounts: Accounts; all: Accounts; one: boolean; group: string; id: string} {
  const group = useGroup();
  const all = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.activeIndex);
  const alone = useHomeOne((s) => s.of.includes(group));
  return useMemo(() => {
    const key = walletKeyOf(front, vaults);
    const its = alone && all.length > 1 ? all.filter((w) => walletKeyOf(w.index, vaults) === key) : [];
    const one = its.length > 0;
    return {accounts: one ? its : all, all, one, group, id: one ? accountWidgets(key) : group};
  }, [alone, all, front, vaults, group]);
}

/**
 * Who comes in front when the entries `goes` picks leave the phone's list: another account of the same wallet, where there is
 * one, not whichever is first on the phone. Null where the one in front stays, or its wallet has no other.
 */
export function nextInFront(goes: (v: VaultRef) => boolean): number | null {
  const {vaults, activeIndex} = useVaults.getState();
  const front = vaults.find((v) => v.index === activeIndex);
  if (!front) return null;
  const gone = new Set(vaults.filter(goes).map((v) => walletKeyOf(v.index, vaults)));
  if (!gone.has(walletKeyOf(front.index, vaults))) return null;
  return walletsOf(groupOf(front, vaults), vaults).find((v) => v.owner && !gone.has(walletKeyOf(v.index, vaults)))?.index ?? null;
}

/** Off the phone's list. */
export function hideAccount(index: number): void {
  const next = nextInFront((v) => v.index === index);
  if (next != null) useWallet.getState().selectVault(next);
  useVaults.getState().hide(index);
}

const SENDS_FROM = 'send.from:';
/** The account in front was chosen on Send: its wallet's Send opens on it the next time, from a Home of all its accounts. */
export function keepSendsFrom(): void {
  const {vaults, activeIndex} = useVaults.getState();
  const front = vaults.find((v) => v.index === activeIndex);
  if (front) setPref(SENDS_FROM + groupOf(front, vaults), walletKeyOf(front.index, vaults));
}
/** Which of a wallet's accounts that is; none chosen yet, or one no longer there: undefined. */
export function sendsFrom(group: string, accounts: {index: number}[]): number | undefined {
  const kept = getPref(SENDS_FROM + group);
  const {vaults} = useVaults.getState();
  return kept ? accounts.find((w) => walletKeyOf(w.index, vaults) === kept)?.index : undefined;
}

/** Home on the account in front alone, where its wallet has others. */
export function homeOnFront(): void {
  const {vaults, activeIndex} = useVaults.getState();
  const front = vaults.find((v) => v.index === activeIndex);
  if (!front) return;
  const group = groupOf(front, vaults);
  if (walletsOf(group, vaults).length > 1) useHomeOne.getState().set(group, true);
}
