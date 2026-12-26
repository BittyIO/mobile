import {useService, useServices} from '@/core/services-store';
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Alert, InteractionManager, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import type {Address} from 'viem';
import {IMPORTED_SECTION, nextNumberOf, phraseOf, useVaults, vaultLabel, type VaultRef} from '@/core/vault-store';
import {vaultAddressOf} from '@/core/active-vault';
import {ownerVaultAddress} from '@/vault/read';
import {useNetwork} from '@/core/network-store';
import {NATIVE, isTronNetwork, type Network} from '@/core/chain';
import {useWallet} from '@/wallet/store';
import * as keyring from '@/wallet/keyring';
import {deviceKeys, fetchOneTimeKeyVaults, fetchOwnedVaults, recall, remember, useVaultDirectory, type FoundVault} from '@/vault/owned-vaults';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {followOwner} from '@/vault/follow-owner';
import {hideOwnerWallets} from '@/vault/owner-wallets';
import {acceptOwnership} from '@/vault/ownership';
import {CopyButton} from '@/components/CopyButton';
import {AddWalletButton, ManageWalletsButton, PinMark, WalletMore} from '@/components/WalletCard';
import {SwipeRow} from '@/components/SwipeRow';
import {WatchMark} from '@/components/WatchMark';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {useWatchOnly} from '@/vault/watch-only';
import {fetchSafe} from '@/vault/safe';
import {relayGasFor} from '@/vault/fee-quote';
import {useAssetCatalog} from '@/core/asset-catalog';
import {useConfirmAction} from '@/components/ConfirmAction';
import {showTx} from '@/components/Toast';
import {makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {asShown, shortAddress} from '@/core/format';
import {useColors, useStyles, type Colors, MONO} from '@/theme';

/**
 * Settings › Vaults: every vault on this phone, and the ones its keys own that are not on it yet.
 *
 * A key owns the vault the factory derives from it and any vault transferred to it, so one key can
 * stand behind several. Those it was given are found by asking the server which vaults each key
 * owns (vault/owned-vaults), each time the page opens and on a pull, and offered under Found with
 * an Add. A vault that has been transferred AWAY is still listed, greyed and marked as no longer
 * yours, so it does not just vanish; it cannot be opened. A long press on any vault, or on an
 * owner's header, copies the address.
 *
 * Choosing a vault makes it the one in front and goes back. One received on another chain switches
 * to that chain first — it exists nowhere else.
 *
 * One list of every vault, grouped by the owner that holds it — a key on this phone, or a Safe added
 * here — under that owner's address. Choosing a vault is one tap whatever its owner; the grouping
 * only says whose it is.
 */
/** The section for vaults signed for by a private key imported on its own, outside every phrase. */
const IMPORTED = IMPORTED_SECTION;
/** The section multisig (Safe) vaults are listed in, after Imported private keys, whoever signs for them. */
const MULTISIG = 'multisig';

export function VaultListScreen() {
  const {t, language} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  useLayoutEffect(() => {
    nav.setOptions({headerRight: () => <ManageWalletsButton onPress={() => nav.navigate('ManageWallets')} />});
  }, [nav]);
  const multisigOn = useService('multisig');
  const network = useNetwork((s) => s.network);
  // Every entry on the phone, removed ones included, and the ones the page lists (see {VaultRef.hidden}).
  const allVaults = useVaults((s) => s.vaults);
  const vaults = useMemo(() => allVaults.filter((v) => !v.hidden), [allVaults]);
  const hideVault = useVaults((s) => s.hide);
  /** The row slid open to show Remove, if any: one at a time. */
  const [swipeOpen, setSwipeOpen] = useState<number | null>(null);
  const activeIndex = useVaults((s) => s.activeIndex);
  const rename = useVaults((s) => s.rename);
  const selectVault = useWallet((s) => s.selectVault);

  const [refresh, setRefresh] = useState(0);
  const [pulled, setPulled] = useState(false);

  /**
   * Who owns a listed vault: a Safe vault its Safe, every other the key that signs for it. A key
   * whose address has not been derived on this phone yet (that takes Face ID, once) goes by its
   * index until it has one, so its vault is still listed under it.
   */
  const ownerOf = (v: VaultRef): string => (v.safe ?? v.owner)?.toLowerCase() ?? `index:${v.index}`;
  // The recovery phrases on this phone, in their order; vaults are listed under each when there is more than one.
  // Read again on coming back to the page as well: a phrase deleted (or added) with no vaults of its
  // own changes no vault, and its section would otherwise stay, empty, until something else did.
  const focused = useIsFocused();
  // A multisig owner's imported key has no wallet of its own on the list (see {hideOwnerWallets}).
  useEffect(() => {
    if (!focused) return;
    void hideOwnerWallets().catch(() => {});
    // And the one marked as chosen is the entry of whoever owns it on this chain.
    void followOwner().catch(() => {});
  }, [focused]);
  /**
   * Each multisig's "signatures needed / owners", read from the Safe on this chain (its chain of
   * record when not deployed here), so the row says 2/3 beside its tag. Read again on coming back:
   * an owner or threshold change made on the multisig page shows at once.
   */
  const [quorum, setQuorum] = useState<Record<string, string>>({});
  const safeKey = vaults.filter((v) => v.safe).map((v) => `${v.safe}:${v.network ?? ''}`).join(',');
  useEffect(() => {
    if (!focused) return;
    let live = true;
    for (const v of vaults) {
      if (!v.safe) continue;
      const safe = v.safe;
      const tries = [network, ...(v.network && v.network !== network ? [v.network as Network] : [])];
      (async () => {
        for (const n of tries) {
          try {
            const info = await fetchSafe(n, safe);
            if (live && info.owners.length) setQuorum((q) => ({...q, [safe.toLowerCase()]: `${info.threshold}/${info.owners.length}`}));
            return;
          } catch {}
        }
      })();
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeKey, network, focused]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const phrases = useMemo(() => keyring.listPhrases(), [vaults, focused]);
  const phraseRank = (id: string) => {
    const i = phrases.findIndex((p) => p.id === id);
    return i < 0 ? phrases.length : i;
  };
  // Every owner this phone can act as: its keys, then the Safes it has added.
  const owners = useMemo(() => {
    const keys: {key: string; address: string | null; keyIndex: number; safe: boolean; phrase: string}[] = deviceKeys(vaults).map((k) => ({
      key: k.address.toLowerCase(),
      address: k.address,
      keyIndex: k.index,
      safe: false,
      phrase: k.phrase,
    }));
    for (const v of vaults)
      if (!v.safe && !v.vault && !v.owner) keys.push({key: `index:${v.index}`, address: null, keyIndex: v.account ?? v.index, safe: false, phrase: phraseOf(v)});
    const safes = vaults
      .filter((v) => v.safe)
      .map((v) => ({key: v.safe!.toLowerCase(), address: v.safe!, keyIndex: v.signerIndex ?? 0, safe: true, phrase: MULTISIG}));
    return [...keys, ...safes.filter((s) => !keys.some((k) => k.key === s.key))].sort((a, b) =>
      a.phrase !== b.phrase ? phraseRank(a.phrase) - phraseRank(b.phrase) : a.safe === b.safe ? a.keyIndex - b.keyIndex : a.safe ? 1 : -1,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaults, phrases]);
  const label = (n: number) => t('mobile.app.vault_n', {n});
  const {found, notYours, transferredTo, ownerNow} = useVaultDirectory(network, vaults, refresh);
  // The ones this phone can only look at, on what the Overview shows.
  const showsAll = useShowsAll();
  const every = useAllNetworks();
  const watchOnly = useWatchOnly(vaults, showsAll ? every : [network]);
  // Every network shown: a multisig's 2/3 only where they all say the same.
  const shared = useSharedQuorum(vaults, every, showsAll);
  const quorumOf = (v: VaultRef): string | undefined => {
    const q = shared.get(v.index);
    return showsAll ? q && `${q.threshold}/${q.owners}` : quorum[v.safe!.toLowerCase()];
  };

  /**
   * What the server says each of this phone's keys holds on this chain, asked when the page opens,
   * when the chain or the keys change, and on a pull. A vault one of them holds is listed under it
   * unless that key's own entry for it already is — a vault the phone still lists under the key
   * that GAVE it away (greyed, no longer yours) must not hide it from the key that has it now.
   */
  type Held = Record<string, Awaited<ReturnType<typeof fetchOwnedVaults>>>;
  // From the last answer for this chain, so a vault already received is in its owner's section at once.
  const [held, setHeld] = useState<Held>(() => recall<Held>('held', network) ?? {});
  const keySig = owners.filter((o) => !o.safe && o.address).map((o) => o.key).join(',');
  useEffect(() => {
    let live = true;
    const keys = owners.filter((o) => !o.safe && o.address);
    setHeld((h) => recall<Held>('held', network) ?? h);
    Promise.all(keys.map((o) => fetchOwnedVaults(network, o.address as Address))).then((rs) => {
      if (!live) return;
      const next = Object.fromEntries(keys.map((o, i) => [o.key, rs[i]]));
      setHeld(next);
      remember('held', network, next);
    });
    return () => {
      live = false;
    };
    // `keySig` stands for the keys: the same keys are the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, keySig, refresh]);

  /**
   * The vaults of each phrase key's one-time keys (quantum-safe keys) on this chain, which the
   * server cannot know of: above all one not created yet that a bridge has paid into, since a bridge
   * out of a quantum-safe vault pays the vault of the one-time key that owns it now. Found from the
   * phone's own keys and the chain (vault/owned-vaults `fetchOneTimeKeyVaults`).
   */
  // Only what a bridge pays out: the stablecoins and the wrapped native coin (see fetchOneTimeKeyVaults).
  const catalog = useAssetCatalog(network);
  const wrapped = NATIVE[network]?.wrapped?.toUpperCase();
  const bridgeTokens = catalog.filter((a) => a.kind === 'stable' || a.symbol.toUpperCase() === wrapped).map((a) => a.address as Address);
  const tokenSig = bridgeTokens.join(',');
  const [oneTime, setOneTime] = useState<Record<string, {vault: Address; key: Address}[]>>({});
  /** The refresh last scanned for: a pull to refresh reads the chain again rather than the cache. */
  const scannedRefresh = useRef(refresh);
  useEffect(() => {
    let live = true;
    const force = scannedRefresh.current !== refresh;
    scannedRefresh.current = refresh;
    const keys = owners.filter((o) => !o.safe && o.address && o.phrase !== IMPORTED_SECTION);
    // After the page has come up, so the scan never competes with the transition into it.
    const task = InteractionManager.runAfterInteractions(() => {
      Promise.all(keys.map((o) => fetchOneTimeKeyVaults(network, o.keyIndex, o.phrase, bridgeTokens, force))).then((rs) => {
        if (live) setOneTime(Object.fromEntries(keys.map((o, i) => [o.key, rs[i]])));
      });
    });
    return () => {
      live = false;
      task.cancel();
    };
    // `keySig` and `tokenSig` stand for the keys and the coins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, keySig, tokenSig, refresh]);
  // Every vault already on the phone for this chain, whoever it is listed under: a one-time key's
  // vault, once added, is its own owner's row and must not be offered again under the account.
  // Removed vaults count: still on the phone, so never offered back as found.
  const onPhone = new Set(allVaults.filter((v) => !v.watch).map((v) => vaultAddressOf(v, network)?.toLowerCase()).filter(Boolean) as string[]);
  /** Hidden, on every chain: not offered back as received under its owner either. */
  const removedAt = new Set(allVaults.filter((v) => v.hidden).map((v) => (v.vault ?? vaultAddressOf(v, network))?.toLowerCase()).filter(Boolean) as string[]);

  /**
   * Every vault, grouped by the owner that holds it: those on this phone, then those the server says
   * it holds that are not on the phone yet (listed the same way — a transfer needs nothing from the
   * receiver), and any handover still waiting for that owner to accept. An owner with none is left out.
   */
  const grouped = owners
    .map((o) => {
      // One transferred away stays, greyed: its details say to whom, and Hide takes it off.
      const listed = vaults.filter((v) => ownerOf(v) === o.key);
      const here = new Set(listed.map((v) => vaultAddressOf(v, network)?.toLowerCase()).filter(Boolean) as string[]);
      const key = {index: o.keyIndex, address: (o.address ?? '0x') as Address, phrase: o.phrase};
      const h = held[o.key];
      const received: FoundVault[] = (h?.owned ?? []).filter((v) => !here.has(v.toLowerCase())).map((vault) => ({vault, key, pending: false}));
      // Owned by (or waiting to be created for) one of this account's one-time keys: that key signs.
      for (const f of oneTime[o.key] ?? []) {
        const at = f.vault.toLowerCase();
        if (onPhone.has(at) || received.some((r) => r.vault.toLowerCase() === at)) continue;
        received.push({vault: f.vault, key: {...key, address: f.key}, pending: false});
      }
      // A wallet owned by a multisig this key co-owns (made a multisig on another phone).
      for (const f of found) {
        if (!f.safe || f.key.address.toLowerCase() !== o.key) continue;
        if (here.has(f.vault.toLowerCase()) || received.some((r) => r.vault.toLowerCase() === f.vault.toLowerCase())) continue;
        received.push(f);
      }
      const waiting: FoundVault[] = (h?.pending ?? []).filter((v) => !here.has(v.toLowerCase())).map((vault) => ({vault, key, pending: true}));
      // Transferred to this owner and still in the vault's timelock: listed now, with when it arrives.
      const incoming: FoundVault[] = (h?.queued ?? [])
        .filter((q) => !here.has(q.vault.toLowerCase()))
        .map((q) => ({vault: q.vault, key, pending: true, readyAt: q.readyAt}));
      return {owner: o, listed, received, waiting, incoming};
    });
  /**
   * Transferred to another owner on this phone, the vault is that owner's now, and only there: it is
   * listed in the new owner's section (received, or its own entry once added) and taken out of the old
   * one's. Listing it in both put the same address on the page twice,
   * once under a key that can no longer open it.
   *
   * Decided by who owns it on the chain now, not by `notYours`: a vault handed to one of the old key's
   * own one-time keys still counts as the old account's there, yet when that key has a section of its
   * own on this page the vault is listed in it, and must not stay under the old one as well. A vault
   * given to a key that has no section here stays where it was, as before. Per chain: a transfer moves
   * the vault on this chain only.
   */
  const shownUnder = new Map<string, Set<string>>();
  const showUnder = (vault: string, owner: string) => {
    const at = vault.toLowerCase();
    shownUnder.set(at, (shownUnder.get(at) ?? new Set()).add(owner));
  };
  for (const g of grouped) {
    for (const v of g.listed) {
      const a = vaultAddressOf(v, network);
      if (a) showUnder(a, g.owner.key);
    }
    for (const f of [...g.received, ...g.incoming]) showUnder(f.vault, g.owner.key);
  }
  const movedHere = (v: VaultRef, owner: string) => {
    const now = ownerNow.get(v.index)?.toLowerCase();
    if (!now || now === owner) return false;
    return !!shownUnder.get(vaultAddressOf(v, network)?.toLowerCase() ?? '')?.has(now);
  };
  const kept = grouped.map((g) => ({...g, listed: g.listed.filter((v) => !movedHere(v, g.owner.key))}));
  /**
   * One row per vault. A vault the phone lists is not ALSO offered as received under another owner:
   * the server (or the one-time key scan) naming a second key for it put the same vault, by the same
   * name, on the page twice — one row plain, the other tagged Received. It is one vault, so it is
   * the listed row, with its name and its pencil, and its own tags and "Transferred from".
   */
  const listedAt = new Set(kept.flatMap((g) => g.listed.map((v) => vaultAddressOf(v, network)?.toLowerCase() ?? '')).filter(Boolean));
  /**
   * A received entry belongs to the chain it was received on. On any other it has no vault, and its
   * row only stood for that chain's (tapping it switches there). Where this chain has an entry of its
   * own at that address — the first owner's, which still owns it here — that row is the vault, and
   * the other chain's one put the same address on the page a second time, under another owner.
   */
  const otherChainDup = (v: VaultRef) => !!v.vault && !vaultAddressOf(v, network) && listedAt.has(v.vault.toLowerCase());
  /**
   * Two entries at the same address on this chain are one vault: an account's own vault, handed by
   * "New key after signing" to one of the account's one-time keys, was also added as received — and
   * since that key's vault is the same derived address on every chain, both rows showed everywhere,
   * under two names. One row is kept: the one in front, else the account's own entry (it signs
   * through the one-time key as well), else the first.
   */
  const keepAt = new Map<string, number>();
  for (const v of kept.flatMap((g) => g.listed)) {
    const at = vaultAddressOf(v, network)?.toLowerCase();
    if (!at) continue;
    const cur = vaults.find((x) => x.index === keepAt.get(at));
    const better = !cur || (v.index === activeIndex) || (cur.index !== activeIndex && !!cur.vault && !v.vault);
    if (better) keepAt.set(at, v.index);
  }
  const sameAddressDup = (v: VaultRef) => {
    const at = vaultAddressOf(v, network)?.toLowerCase();
    return !!at && keepAt.get(at) !== v.index;
  };
  const allGroups = kept
    .map((g) => ({
      ...g,
      listed: g.listed.filter((v) => !otherChainDup(v) && !sameAddressDup(v)),
      received: g.received.filter((f) => !listedAt.has(f.vault.toLowerCase()) && !removedAt.has(f.vault.toLowerCase())),
    }))
    .filter((g) => g.listed.length + g.received.length + g.waiting.length + g.incoming.length > 0);
  const allGone = (g: (typeof allGroups)[number]) => g.listed.length > 0 && g.listed.every((v) => notYours.has(v.index)) && !g.received.length && !g.waiting.length && !g.incoming.length;
  // Pinned ones (WalletDetailScreen) leave their owner's place for the top of the page.
  const watched = vaults.filter((v) => v.watch && vaultAddressOf(v, network) && !shownUnder.has(v.vault!.toLowerCase()));
  const pinned = allGroups.filter((g) => g.owner.phrase !== MULTISIG || (multisigOn && !isTronNetwork(network))).flatMap((g) => g.listed.filter((v) => v.pinned)).concat(watched.filter((v) => v.pinned));
  const groups = allGroups
    .map((g) => ({...g, listed: g.listed.filter((v) => !v.pinned)}))
    .filter((g) => g.listed.length + g.received.length + g.waiting.length + g.incoming.length > 0)
    // An owner whose wallets are all transferred away comes after the ones that can be opened.
    .sort((a, b) => Number(allGone(a)) - Number(allGone(b)));
  /**
   * The name a vault already has on this phone, by its address on this chain: a vault moved to another
   * of the phone's owners keeps the name it was given under the old one.
   */
  /** The address of the vault in front, on this chain. */
  const activeAt = (() => {
    const v = vaults.find((x) => x.index === activeIndex);
    return v ? vaultAddressOf(v, network)?.toLowerCase() ?? null : null;
  })();
  const nameAt = (vault: string): string => {
    const at = vault.toLowerCase();
    return vaults.find((v) => v.name && vaultAddressOf(v, network)?.toLowerCase() === at)?.name ?? '';
  };
  // The name a vault not on the phone yet will have once it is: its phrase's next numbers, in order.
  const promised: Record<string, number> = {};
  const pendingLabel = (section: string) => {
    promised[section] = (promised[section] ?? -1) + 1;
    return label(nextNumberOf(vaults, section, promised[section]));
  };

  /** An address shortened, as the network in front writes it: 0x111111…000000, or T… on Tron. */
  const shortAddr = shortAddress;
  /**
   * Who a received vault came from, where this phone can tell: one of its own keys whose own vault
   * (the one the factory derives from it) this is. A vault from anyone else stays just "Received" —
   * the vault does not record its previous owner.
   *
   * `self` is the key the row is listed under. A vault that is THAT key's own (an entry for its own
   * derived vault, as a one-time key's is) came from nobody: it was not transferred, and saying
   * "Transferred from" its own owner made no sense.
   */
  const fromOf = (vault: string, self?: string | null): string | null => {
    const o = owners.find((x) => !x.safe && x.address && ownerVaultAddress(x.address as Address, network).toLowerCase() === vault.toLowerCase());
    if (!o?.address || (self && o.address.toLowerCase() === self.toLowerCase())) return null;
    return o.address;
  };
  /** The key's own vault, the one the factory derives from it: not received from anyone. */
  const ownVault = (vault: string, self?: string | null): boolean =>
    !!self && ownerVaultAddress(self as Address, network).toLowerCase() === vault.toLowerCase();

  const stable = useAssetCatalog(network).find((a) => a.kind === 'stable')?.address;
  const {ask, sheet} = useConfirmAction();

  const choose = (v: VaultRef) => {
    // Transferred away: it cannot be opened.
    if (!v.owner || notYours.has(v.index)) return;
    // Never onto a network this build does not offer (Tron, in a store release).
    // Choosing a vault never changes the network, and any vault can be chosen on any network: one not
    // activated here is chosen to activate it, one whose key is not unlocked yet to unlock it. One that
    // has no vault on this chain (received on another) shows its balances as 0 (see useVaultBalances).
    selectVault(v.index);
    nav.goBack();
  };

  /**
   * Take a vault handed to one of this device's keys and not yet accepted — the second step of the
   * two-step handover the vaults deployed today use — then list it and choose it. Signed by THAT
   * key, which need not be the key of the vault in front.
   */
  const onAccept = (f: FoundVault) =>
    ask({
      title: t('mobile.vaults.accept_title'),
      message: f.vault,
      gas: relayGasFor({}),
      otherWallet: true,
      run: async () => {
        if (!stable) return;
        const tx = showTx(t('mobile.vaults.accept_title'), network);
        try {
          const account = f.key.phrase === IMPORTED ? await keyring.unlockImported(f.key.address) : await keyring.unlock(f.key.index, f.key.phrase);
          if (!account) return tx.done();
          tx.success(await acceptOwnership({account, vault: f.vault, network, stableCoin: stable}));
          onAddFound(f);
        } catch (e) {
          tx.error(String((e as Error)?.message ?? e));
        }
      },
    });

  /** Put a vault this device's key owns by transfer on the list, on this chain, and choose it. */
  const onAddFound = (f: FoundVault) => {
    // Already on the list at this address (an account's own vault, now its one-time key's): that row
    // is the vault — choose it rather than add the same one again under another entry.
    const listedHere = vaults.find((v) => !v.watch && vaultAddressOf(v, network)?.toLowerCase() === f.vault.toLowerCase());
    if (listedHere) {
      selectVault(listedHere.index);
      nav.goBack();
      return;
    }
    // A multisig this phone's key co-owns: listed as the multisig's wallet, signed for by that key.
    if (f.safe) {
      const signer = f.key.phrase === IMPORTED ? {address: f.key.address} : {index: f.key.index, address: f.key.address, phrase: f.key.phrase};
      const at = f.vault.toLowerCase() === ownerVaultAddress(f.safe, network).toLowerCase() ? undefined : {vault: f.vault, network};
      selectVault(useVaults.getState().addSafe(f.safe, signer, at));
      // Multisig is off by default on a phone with none; adding one is asking for it.
      useServices.getState().set('multisig', true);
      nav.goBack();
      return;
    }
    const index = useVaults.getState().addReceived(f.vault, network, f.key.index, f.key.address, f.key.phrase);
    // The name it had under its old owner goes with it.
    const name = nameAt(f.vault);
    if (name && !useVaults.getState().vaults.find((v) => v.index === index)?.name) rename(index, name);
    selectVault(index);
    nav.goBack();
  };

  /**
   * Remove, asked first: only this phone's list changes. The vault, its money and its owner on
   * chain stay as they are, and it comes back as it was from Removed vaults.
   */
  const confirmRemove = (v: VaultRef) =>
    Alert.alert(t('mobile.walletdetail.hide_title', {name: vaultLabel(v, label)}), t('mobile.vaults.hide_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {text: t('mobile.vaults.hide'), style: 'destructive', onPress: () => hideVault(v.index)},
    ]);

  /** A smart wallet not on the phone's list yet, as the entry adding it would make: for its details. */
  const entryOf = (f: FoundVault): VaultRef => ({
    index: -1,
    name: '',
    owner: f.safe ?? f.key.address,
    safe: f.safe,
    signer: f.key.address,
    vault: f.vault,
    network,
    ...(f.key.phrase === IMPORTED ? {imported: true} : {signerIndex: f.key.index, phrase: f.key.phrase}),
  });

  const row = (v: VaultRef) => {
    const on = v.index === activeIndex;
    const gone = notYours.has(v.index);
    const address = vaultAddressOf(v, network);
    // A received vault on another chain, with no vault on this one: its own address, the one it has there.
    const elsewhere = !!v.vault && !address;
    const from = v.vault && !elsewhere ? fromOf(v.vault, v.owner) : null;
    // Received from someone this phone cannot name. Named, the row says "Transferred from" instead;
    // the key's own vault was received from no one.
    const received = !v.safe && !v.watch && !!v.vault && !from && !ownVault(v.vault, v.owner);
    const tag = v.safe ? t('mobile.vaults.tag_safe') : received ? t('mobile.vaults.tag_received') : null;
    return (
      // Swiped left: Remove, off this phone's list only, restorable from Manage wallets › Hidden wallets.
      <View key={v.index} style={styles.group}>
      <SwipeRow
        open={swipeOpen === v.index}
        onOpen={() => setSwipeOpen(v.index)}
        onClose={() => setSwipeOpen((o) => (o === v.index ? null : o))}
        actionLabel={t('mobile.vaults.hide')}
        onAction={() => confirmRemove(v)}
        disabled={vaults.length <= 1}>
      <Pressable
        style={({pressed}) => [styles.vaultRow, gone && styles.gone, pressed && styles.pressed]}
        // A row slid open closes on a tap, rather than choosing the vault under the finger.
        onPress={() => (swipeOpen != null ? setSwipeOpen(null) : choose(v))}>
        <View style={styles.vaultText}>
          <View style={styles.nameLine}>
            <Text style={styles.name} numberOfLines={1}>
              {vaultLabel(v, label)}
            </Text>
            {watchOnly.has(v.index) ? <WatchMark /> : null}
            {v.pinned ? <PinMark /> : null}
            {tag ? <Text style={styles.tag}>{tag}</Text> : null}
            {v.safe && quorumOf(v) ? <Text style={styles.tag}>{quorumOf(v)}</Text> : null}
            {on ? <Text style={styles.check}>✓</Text> : null}
          </View>
          {/* Full: vaults are told apart by their address, so none of it is cut. One line where it
              fits; where it does not (the accessibility text sizes) it fills the first line and
              runs on to the next, at the same size. Never shrunk to fit: iOS shrank some rows'
              addresses far smaller than others' of the same length. */}
          <Text style={styles.addr}>
            {elsewhere ? asShown(v.vault!) : address ? asShown(address) : t('mobile.settings.vault_unlock_first')}
          </Text>
          {from ? <Text style={styles.fromText}>{t('mobile.vaults.transferred_from', {address: shortAddr(from)})}</Text> : null}
          {/* Transferred away: to whom, in full, so it can be checked against the receiving key. */}
          {gone ? <Text style={styles.goneText}>{t('mobile.vaults.transferred_to', {address: transferredTo.get(v.index) ?? ''})}</Text> : null}
        </View>
        {/* Its name, address, owner and key, and pinning: all on its own page. */}
        <WalletMore name={vaultLabel(v, label)} onPress={() => nav.navigate('WalletDetail', {kind: 'vault', index: v.index, from: from ?? undefined, to: gone ? transferredTo.get(v.index) : undefined})} />
      </Pressable>
      </SwipeRow>
      </View>
    );
  };

  /**
   * One owner's cards — its vaults on the phone, those the server says it holds, any handover still
   * waiting.
   */
  const groupRows = ({listed, received, waiting, incoming, owner}: (typeof groups)[number]) => [
    ...listed.map(row),
    ...received.map((f) => {
      const name = nameAt(f.vault) || pendingLabel(owner.phrase);
      const from = fromOf(f.vault, f.key.address);
      return (
        <View key={f.vault} style={styles.group}>
          <Pressable style={({pressed}) => [styles.vaultRow, pressed && styles.pressed]} onPress={() => onAddFound(f)}>
            <View style={styles.vaultText}>
              <View style={styles.nameLine}>
                <Text style={styles.name} numberOfLines={1}>
                  {name}
                </Text>
                {f.safe ? (
                  <Text style={styles.tag}>{t('mobile.multisigsetup.title')}</Text>
                ) : from || ownVault(f.vault, f.key.address) ? null : (
                  <Text style={styles.tag}>{t('mobile.vaults.tag_received')}</Text>
                )}
                {/* The vault in front, moved here from its old owner's section: the check goes with it. */}
                {activeAt === f.vault.toLowerCase() ? <Text style={styles.check}>✓</Text> : null}
              </View>
              <Text style={styles.addr}>{asShown(f.vault)}</Text>
              {from ? <Text style={styles.fromText}>{t('mobile.vaults.transferred_from', {address: shortAddr(from)})}</Text> : null}
            </View>
            <WalletMore name={name} onPress={() => nav.navigate('WalletDetail', {kind: 'vault', entry: entryOf(f), name, from: from ?? undefined})} />
          </Pressable>
        </View>
      );
    }),
    // Handed to this owner and waiting for it to accept (older vaults): a signature.
    ...waiting.map((f) => (
      <View key={f.vault} style={[styles.group, styles.vaultRow]}>
        <View style={styles.vaultText}>
          <View style={styles.addrLine}>
            <Text style={[styles.addr, styles.addrText]}>{asShown(f.vault)}</Text>
            <CopyButton address={f.vault} />
          </View>
          <Text style={styles.goneText}>{t('mobile.vaults.pending_note')}</Text>
        </View>
        <Pressable onPress={() => onAccept(f)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>{t('mobile.vaults.accept')}</Text>
        </Pressable>
      </View>
    )),
    // Transferred to this owner, still in the vault's timelock: nothing to do but wait, so no
    // button — the vault becomes this key's by itself, and is then listed like any received one.
    ...incoming.map((f) => {
      const name = pendingLabel(owner.phrase);
      return (
        <View key={f.vault} style={[styles.group, styles.vaultRow]}>
          <View style={styles.vaultText}>
            <View style={styles.nameLine}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              <Text style={styles.tag}>{t('mobile.vaults.tag_received')}</Text>
            </View>
            <Text style={styles.addr}>{asShown(f.vault)}</Text>
            <Text style={styles.goneText}>
              {t('mobile.vaults.arriving', {date: new Date((f.readyAt ?? 0) * 1000).toLocaleString(language, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'})})}
            </Text>
          </View>
          <WalletMore name={name} onPress={() => nav.navigate('WalletDetail', {kind: 'vault', entry: entryOf(f), name})} />
        </View>
      );
    }),
  ];

  /**
   * Some owners' cards: under each owner's address with "Show owners" on, otherwise one after
   * another.
   */
  const renderGroups = (gs: typeof groups) => {
    if (!gs.length) return null;
    return (
      <View style={styles.cards}>
        {gs.map((g) => (
          <React.Fragment key={g.owner.key}>{groupRows(g)}</React.Fragment>
        ))}
      </View>
    );
  };

  // One section per recovery phrase (its name, its vaults), and one for Safes signed by imported keys.
  const phraseName = (n: number) => t('mobile.phrases.phrase_n', {n});
  const sections = [
    ...phrases.map((p) => ({id: p.id, label: keyring.phraseLabel(p, phraseName), groups: groups.filter((g) => g.owner.phrase === p.id)})),
    ...(groups.some((g) => g.owner.phrase === IMPORTED)
      ? [{id: IMPORTED, label: t('mobile.phrases.imported_keys'), groups: groups.filter((g) => g.owner.phrase === IMPORTED)}]
      : []),
  ];
  // Every multisig vault, whichever key signs for it: cards like the others', told apart by their tag,
  // with no header. Tron has none, and Settings › Services can hide them (they stay on the phone).
  const multisig = multisigOn && !isTronNetwork(network) ? groups.filter((g) => g.owner.phrase === MULTISIG) : [];

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}
      refreshControl={
        <RefreshControl
          refreshing={pulled}
          onRefresh={() => {
            setPulled(true);
            setRefresh((n) => n + 1);
            setTimeout(() => setPulled(false), 800);
          }}
          tintColor={c.text}
        />
      }>
      {/* Every vault on one list; its owner is in its details (⋯). With more than one recovery phrase, each phrase's vaults are listed under its name. */}
      {/* With sections, multisigs come before the first header: under one, they would read as its. */}
      {pinned.length || (sections.length > 1 && multisig.length) ? (
        <View style={styles.cards}>
          {pinned.map(row)}
          {sections.length > 1 ? renderGroups(multisig) : null}
        </View>
      ) : null}
      {sections.length > 1 ? (
        // One with nothing to list (all of its wallets pinned or hidden) has no header either.
        sections.filter((sec) => sec.groups.length).map((sec) => (
          <View key={sec.id} style={styles.section}>
            {/* A phrase's header opens its page (reveal, rename, delete). Imported keys' is a label:
                each key is managed in its wallet's details. */}
            <Pressable
              hitSlop={4}
              style={({pressed}) => [styles.sectionHead, pressed && styles.pressed]}
              disabled={sec.id === IMPORTED}
              onPress={() => nav.navigate('VaultRecoveryPhrase', {phrase: sec.id})}
              accessibilityRole={sec.id === IMPORTED ? undefined : 'button'}>
              <Text style={[styles.groupLabel, styles.sectionLabel]}>{sec.label}</Text>
              {sec.id === IMPORTED ? null : <Text style={styles.sectionChev}>›</Text>}
            </Pressable>
            {renderGroups(sec.groups)}
          </View>
        ))
      ) : (
        renderGroups([...groups.filter((g) => g.owner.phrase !== MULTISIG), ...multisig])
      )}
      {watched.some((v) => !v.pinned) ? (
        <View style={sections.length > 1 ? styles.section : undefined}>
          {sections.length > 1 ? (
            <View style={styles.sectionHead}>
              <Text style={[styles.groupLabel, styles.sectionLabel]}>{t('mobile.watch.label')}</Text>
            </View>
          ) : null}
          <View style={styles.cards}>{watched.filter((v) => !v.pinned).map(row)}</View>
        </View>
      ) : null}
      <AddWalletButton onPress={() => nav.navigate('AddWallet', {kind: 'vault'})} />
      {sheet}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
    vaultRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, minHeight: 56},
    vaultText: {flex: 1, gap: 3},
    nameLine: {flexDirection: 'row', alignItems: 'center', gap: 6},
    name: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    tag: {color: c.subtext, fontSize: 11, fontWeight: '600', borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden'},
    // Full, and small enough to wrap to two lines rather than be cut: vaults are told apart by
    // their address, and an elided middle is where two would differ.
    // A row with no name line (a handover to accept): the address, its copy button at the top right.
    addrLine: {flexDirection: 'row', alignItems: 'flex-start', gap: 6},
    addrText: {flexShrink: 1},
    addr: {color: c.subtext, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
    gone: {opacity: 0.45},
    goneText: {color: c.warning, fontSize: 12},
    fromText: {color: c.subtext, fontSize: 12},
    pressed: {opacity: 0.6},
    checkHidden: {opacity: 0},
    link: {color: c.accent, fontSize: 15, fontWeight: '600'},
    // A card for each wallet.
    cards: {gap: 12},
    sectionHead: {flexDirection: 'row', alignItems: 'center', marginTop: 8, marginBottom: 6, paddingRight: 16},
    sectionLabel: {flexShrink: 1, marginTop: 0, marginBottom: 0},
    sectionChev: {color: c.subtext, fontSize: 18, fontWeight: '300', marginLeft: 4},
  });
