import {useMemo} from 'react';
import type {Address} from 'viem';
import {useHiddenWallets, walletAddressOf, walletNumber} from '@/core/account-mode';
import {groupOfWallet, userKind} from '@/core/group-rule';
import {getPref, setPref} from '@/core/prefs';
import {eachWallet, sameWalletAs, useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {useWallet} from '@/wallet/store';

export {userId, userKind} from '@/core/group-rule';

/**
 * The user in front (a seed phrase, or an imported key, a multisig, a watched address): the wallet in front's. The Overview adds up its wallets, Accounts lists them,
 * and the avatar at the top left moves to another ({pickGroup}). There is no choice of its own to keep:
 * it follows the wallet, so the two never disagree.
 */
export const groupOf = (v: VaultRef, vaults: VaultRef[] = useVaults.getState().vaults): string => accountOf(ownGroupOf(v, vaults), vaults);

/** The user a wallet is by itself, whichever account it was added to. */
export const ownGroupOf = (v: VaultRef, vaults: VaultRef[]): string => groupOfWallet(sameWalletAs(v.index, vaults));

/**
 * The account `own` is in: itself, or the one its wallet was added to from Wallets' plus, for as long as
 * that one is on the phone. A seed phrase is always its own.
 */
export function accountOf(own: string, vaults: VaultRef[]): string {
  // Nearly always nothing was: no need to look.
  if (userKind(own) === 'phrase' || !vaults.some((v) => v.under)) return own;
  const seen = new Set([own]);
  for (let at = own; ; ) {
    const under = vaults.find((v) => v.under && ownGroupOf(v, vaults) === at)?.under;
    if (!under || seen.has(under) || !vaults.some((v) => ownGroupOf(v, vaults) === under)) return at;
    seen.add(under);
    at = under;
  }
}

/**
 * The wallet just added, now in front, goes in the account `into`. Not one the phone was already showing
 * (`before`, the list before it was added): that one stays in its account.
 */
export function joinAccount(into: string | undefined, before: VaultRef[]): void {
  if (!into) return;
  const {vaults, activeIndex} = useVaults.getState();
  const at = walletKeyOf(activeIndex, vaults);
  const same = sameWalletAs(activeIndex, vaults);
  // One only watched until now, whose key has just come, is new here.
  const shown = (v: VaultRef) => !v.hidden && (!v.watch || !!same[0].watch);
  if (!same.length || before.some((v) => shown(v) && walletKeyOf(v.index, before) === at)) return;
  put(ownGroupOf(same[0], vaults), into, vaults);
}

function put(own: string, into: string, vaults: VaultRef[]): void {
  if (userKind(own) === 'phrase') return;
  // The account itself is in no other: one it was once added to may come back to the phone.
  const of = new Map<number, string | undefined>(vaults.filter((v) => v.under && ownGroupOf(v, vaults) === into).map((v) => [v.index, undefined]));
  if (own !== into) vaults.filter((v) => ownGroupOf(v, vaults) === own).forEach((v) => of.set(v.index, into));
  useVaults.getState().setUnder(of);
}

/**
 * What the account `into` can be given of what the phone already has: each imported key, multisig and watched
 * address in another account, once, by the wallet that speaks for it. Never a seed phrase's own.
 */
export function importedElsewhere(into: string, vaults: VaultRef[]): {own: string; entry: VaultRef; alone: boolean}[] {
  const out = new Map<string, {own: string; entry: VaultRef; alone: boolean}>();
  for (const v of eachWallet(vaults)) {
    const own = ownGroupOf(v, vaults);
    if (v.hidden || out.has(own) || userKind(own) === 'phrase') continue;
    const now = accountOf(own, vaults);
    if (now !== into) out.set(own, {own, entry: v, alone: now === own});
  }
  return [...out.values()];
}

/** Those of them inside another wallet, which can be taken out to be one of their own ({moveOut}). One that is already is in Choose wallet. */
export const importedInside = (vaults: VaultRef[]) => importedElsewhere('', vaults).filter((x) => !x.alone);

/** Moves one of those, `own`, to the account `into`, with what had been added to it. Nothing on chain changes, nor who signs for it. */
export const moveToAccount = (own: string, into: string): void => put(own, into, useVaults.getState().vaults);

/** Back to a wallet of its own, the way {moveToAccount} came. */
export function moveOut(own: string): void {
  const {vaults, setUnder} = useVaults.getState();
  setUnder(new Map(vaults.filter((v) => ownGroupOf(v, vaults) === own).map((v) => [v.index, undefined])));
}

/** Each smart wallet of `group` on the phone's list, once. */
export const walletsOf = (group: string, vaults: VaultRef[] = useVaults.getState().vaults): VaultRef[] =>
  eachWallet(vaults).filter((v) => !v.hidden && groupOf(v, vaults) === group);

/** The users that are no seed phrase, in the order of their wallets: imported keys, multisigs, watched addresses. */
export const otherUsers = (vaults: VaultRef[]): string[] =>
  [...new Set(vaults.map((v) => groupOf(v, vaults)))].filter((g) => userKind(g) !== 'phrase' && walletsOf(g, vaults).length > 0);

export function useGroup(): string {
  const vaults = useVaults((s) => s.vaults);
  const front = useVaults((s) => s.activeIndex);
  return useMemo(() => {
    const v = vaults.find((x) => x.index === front) ?? vaults[0];
    return groupOf(v, vaults);
  }, [vaults, front]);
}

const lastKey = (group: string) => `group.last:${group}`;

/** Another user in front: on the wallet of it last used, else its first. */
export function pickGroup(group: string): void {
  const {vaults, activeIndex} = useVaults.getState();
  const now = vaults.find((v) => v.index === activeIndex);
  if (now) {
    const from = groupOf(now, vaults);
    if (from === group) return;
    setPref(lastKey(from), walletKeyOf(activeIndex, vaults));
  }
  const its = walletsOf(group, vaults).filter((v) => v.owner);
  const last = getPref(lastKey(group));
  const to = its.find((v) => walletKeyOf(v.index, vaults) === last) ?? its[0];
  if (to) useWallet.getState().selectVault(to.index);
}

export type WalletRow = {address: Address; number: number; entry: VaultRef};

/**
 * Every normal wallet the phone's list holds, one per KEY: a key's own vault and a vault it received are
 * two entries but one wallet. Safe vaults have none; entries removed from Accounts are left out.
 * `which` picks the side of Accounts › Hidden wallets to list.
 */
export function walletRows(vaults: VaultRef[], hidden: string[], which: 'shown' | 'hidden'): WalletRow[] {
  const byKey = new Map<string, WalletRow>();
  for (const v of vaults) {
    if (v.hidden) continue;
    const address = walletAddressOf(v, vaults);
    if (!address) continue;
    const key = address.toLowerCase();
    if (hidden.includes(key) !== (which === 'hidden')) continue;
    const seen = byKey.get(key);
    // The key's own vault's entry over a received one: it is the entry the key was created as.
    if (!seen || (seen.entry.vault && !v.vault)) byKey.set(key, {address, number: walletNumber(v, vaults), entry: v});
  }
  return [...byKey.values()].sort((a, b) => a.number - b.number);
}

/** The wallets of the seed phrase in front, by address: its smart wallets or, `normal`, its normal ones. */
export function useGroupWallets(normal: boolean): {index: number; address: Address}[] {
  const group = useGroup();
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  return useMemo(
    () =>
      normal
        ? walletRows(vaults, hidden, 'shown')
            .filter((r) => groupOf(r.entry, vaults) === group)
            .map((r) => ({index: r.entry.index, address: r.address}))
        : walletsOf(group, vaults).flatMap((v) => {
            const at = walletKeyOf(v.index, vaults);
            return at.startsWith('0x') ? [{index: v.index, address: at as Address}] : [];
          }),
    [normal, group, vaults, hidden],
  );
}
