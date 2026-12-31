import React, {useCallback, useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View} from 'react-native';
import {useFocusEffect, useIsFocused, useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {Address} from 'viem';
import type {RootStackParamList} from '@/App';
import {VAULT_OWNERSHIP_ABI} from '@/core/abi';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {asShown} from '@/core/format';
import {hideAccount, nextInFront} from '@/core/home-view';
import {networkLabel, useNetwork} from '@/core/network-store';
import {actOn, useAllNetworks} from '@/core/network-view';
import {usePinnedWallets, walletAddressOf, walletNumber} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {groupOf, moveOut, ownGroupOf} from '@/core/wallet-groups';
import {eachWallet, IMPORTED_SECTION, keyIndexOf, multisigEntryOf, phraseOf, useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {hdPathName, hdPathOf} from '@/wallet/hd-path';
import {keyOnPhone, ownersOnPhone, readSafeState, type SafeState} from '@/vault/safe-owners';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useWatchOnly} from '@/vault/watch-only';
import {useSmartOnes} from '@/vault/watched-smart';
import {listPhrases, phraseLabel} from '@/wallet/keyring';
import {isOwnKey} from '@/wallet/rotation';
import {useWallet} from '@/wallet/store';
import {keyPathOf} from '@/wallet/rotation-store';
import {confirmDeleteKey} from '@/components/delete-key';
import {CopyButton} from '@/components/CopyButton';
import {showToast} from '@/components/Toast';
import {WatchMark} from '@/components/WatchMark';
import {MultisigTag} from '@/components/QuorumMark';
import {PencilIcon} from '@/components/EditButton';
import {TabIcon} from '@/components/TabIcon';
import {WalletQr, type ReceiveOf} from '@/components/ReceiveSheet';
import {SettingsGroup, makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useColors, useStyles, type Colors} from '@/theme';
import {hideWallet} from './WalletListScreen';

/**
 * Choose wallet › ⋯: one wallet in full — its name, its address, who owns it, where its key comes
 * from (with every other address of that phrase, and both backups), and whether it is kept at the top
 * of the list or hidden from it.
 *
 * `kind` says which of the entry's two accounts it is about: the smart wallet, or the key's own
 * address (a normal wallet, which has no owner but itself). `entry` is a smart wallet one of this
 * phone's keys was given that is not on the list yet: the same facts, with nothing to rename or pin.
 */
export function WalletDetailScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {index, entry, name: given, kind, from, to} = useRoute<RouteProp<RootStackParamList, 'WalletDetail'>>().params;
  const current = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  const listed = useVaults((s) => s.vaults.find((x) => x.index === index));
  const rename = useVaults((s) => s.rename);
  const pinVault = useVaults((s) => s.pin);
  const pinnedWallets = usePinnedWallets((s) => s.pinned);
  const pinWallet = usePinnedWallets((s) => s.set);
  const smart = kind === 'vault';
  const [owner, setOwner] = useState<Address | null | 'reading' | 'failed'>('reading');
  // Owned by a multisig of this phone's, whose own entry knows how it signs: the one listed can be the key's that created it.
  const its = smart && listed && !listed.safe ? multisigEntryOf(listed.index, vaults) : undefined;
  // What is at the address, and where, stays the listed one's to say.
  const first = listed ?? entry;
  const v = its && owner?.toLowerCase() === its.safe.toLowerCase() ? its : first;
  const [draft, setDraft] = useState(listed?.name ?? '');

  const here = smart ? vaultAddressOf(first, current) : walletAddressOf(first, vaults);
  // Received on another chain: it exists there, at its own address.
  const elsewhere = smart && !here && !!first?.vault;
  const address = here ?? (elsewhere ? first!.vault! : null);
  const network = elsewhere ? (first!.network as Network) : current;

  // The address as a QR code, beside it. None while the address is not known yet, nor once it is
  // transferred away: what is sent to it is someone else's.
  const shownName = given ?? ((smart && listed?.name) || (v ? (smart ? vaultLabel(v, (n) => t('mobile.app.vault_n', {n})) : t('mobile.account.wallet_n', {n: walletNumber(v, vaults)})) : ''));
  const paidTo = to ? null : address;
  const paid: ReceiveOf | null = !v || !paidTo ? null : smart && first ? {name: shownName, entry: first} : {name: shownName, address: paidTo};

  // Its settings, from the header. Its own only: none for a watched address that is no smart wallet, nor once transferred away.
  const settable = useSmartOnes(smart && listed && !to ? [listed] : []).length > 0;
  useLayoutEffect(() => {
    // Those pages are of the account in front, so this one comes there first; were it not to, never another's.
    const open = () => {
      const front = () => walletKeyOf(useVaults.getState().activeIndex, useVaults.getState().vaults) === walletKeyOf(index!, useVaults.getState().vaults);
      if (!front()) useWallet.getState().selectVault(index!);
      if (front()) nav.navigate('WalletSettings');
    };
    nav.setOptions({
      headerRight: settable
        ? () => (
            <Pressable onPress={open} hitSlop={6} style={({pressed}) => [styles.settings, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${t('vault.settings')}: ${shownName}`}>
              <TabIcon name="Settings" color={c.text} size={22} />
            </Pressable>
          )
        : undefined,
    });
  }, [nav, settable, index, shownName, styles, c, t]);

  // The owner is the chain's answer: a smart wallet may have moved to a one-time key, a multisig or
  // someone else since it was created. One not activated yet belongs to the key it is derived from.
  const derived = first?.watch ? null : (first?.owner ?? null);
  // Read again on coming back: it is changed on pages opened from here. What is shown stays up meanwhile.
  const focused = useIsFocused();
  useEffect(() => {
    if (!smart || !address || !focused) return;
    let live = true;
    setOwner((o) => (o === 'failed' ? 'reading' : o));
    (async () => {
      const client = publicClientFor(network);
      const code = await client.getCode({address});
      if (!code || code === '0x') return derived;
      return client.readContract({address, abi: VAULT_OWNERSHIP_ABI, functionName: 'owner'}) as Promise<Address>;
    })().then(
      (o) => live && setOwner(o),
      () => live && setOwner('failed'),
    );
    return () => {
      live = false;
    };
  }, [smart, address, network, derived, focused]);

  // A multisig's owners and how many of them must sign, as the chain has them. Read on focus: they
  // are changed on their own page, a tap away.
  const safe = smart ? (v?.safe ?? null) : null;
  const [multisig, setMultisig] = useState<SafeState | 'reading' | 'missing' | 'failed'>('reading');
  const readMultisig = useCallback(() => {
    if (!safe) return;
    let live = true;
    // What is already shown stays up while it is read again.
    setMultisig((m) => (typeof m === 'string' ? 'reading' : m));
    (async () => {
      const code = await publicClientFor(network).getCode({address: safe});
      return !code || code === '0x' ? ('missing' as const) : readSafeState(network, safe);
    })().then(
      (m) => live && setMultisig(m),
      () => live && setMultisig('failed'),
    );
    return () => {
      live = false;
    };
  }, [safe, network]);
  useFocusEffect(readMultisig);

  // On every network, as wherever else its name is.
  const every = useAllNetworks();
  const listedOnes = useMemo(() => (smart && listed ? [listed] : []), [smart, listed]);
  useWatchOnly(listedOnes, every); // reads the owners
  const quorum = useSharedQuorum(listedOnes, every, smart).get(listed?.index ?? -1);

  if (!v) return null;

  const known = owner !== 'reading' && owner !== 'failed' ? owner : null;
  // The key this phone signs for it with: for a multisig the owner it holds; otherwise the owner
  // itself where that is one of the phone's keys (it may have moved to a one-time one).
  const base = v.signer ?? v.owner;
  const keyAddress = v.watch ? null : !smart ? address : v.safe ? (v.signer ?? null) : isOwnKey(known, base) ? known : base;
  const oneTime = v.imported ? null : keyPathOf(keyAddress);
  const path = v.imported || v.watch ? null : oneTime ? hdPathOf(oneTime.index, oneTime.k) : hdPathOf(keyIndexOf(v));
  const phrase = v.imported ? undefined : listPhrases().find((p) => p.id === phraseOf(v));

  const label = smart
    ? vaultLabel({...v, name: ''}, (n) => t('mobile.app.vault_n', {n}), vaults)
    : t('mobile.account.wallet_n', {n: walletNumber(v, vaults)});
  const pinned = smart ? !!listed?.pinned : !!address && pinnedWallets.includes(address.toLowerCase());

  const editable = smart && !!listed;
  const editName = () =>
    Alert.prompt(
      t('mobile.payments.edit_name'),
      address ? asShown(address) : undefined,
      [
        {text: t('common.cancel'), style: 'cancel'},
        {text: t('vault.save'), onPress: (x?: string) => rename(listed!.index, x ?? '')},
      ],
      'plain-text',
      listed?.name,
    );

  // An imported key goes from here, with every wallet it signs for; a phrase's is the phrase's.
  const importedKey = listed?.imported ? (listed.signer ?? listed.owner) : null;

  // Imported by itself, and moved or added to another wallet: what it would be on its own.
  const own = smart && listed ? ownGroupOf(listed, vaults) : null;
  const movedIn = !!own && groupOf(listed!, vaults) !== own;

  const lastOne = smart && eachWallet(vaults.filter((x) => !x.hidden)).length <= 1;
  const onHide = () =>
    Alert.alert(
      t('mobile.walletdetail.hide_title', {name: (smart && listed?.name) || label}),
      t(smart ? 'mobile.vaults.hide_body' : 'mobile.account.hide_wallet_body'),
      [
        {text: t('common.cancel'), style: 'cancel'},
        {
          text: t('mobile.walletdetail.hide'),
          style: 'destructive',
          onPress: () => {
            if (smart) hideAccount(listed!.index);
            else hideWallet(address!, current);
            nav.goBack();
          },
        },
      ],
    );

  /** A watched wallet is taken off for good: there is nothing here to keep but its address. */
  const onStop = () =>
    Alert.alert(`${t('mobile.watch.remove')}: ${listed!.name || label}`, t('mobile.watch.remove_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.watch.remove'),
        style: 'destructive',
        onPress: () => {
          const next = nextInFront((v) => v.index === listed!.index);
          if (next != null) useWallet.getState().selectVault(next);
          useVaults.getState().remove(listed!.index);
          useWallet.getState().selectVault(useVaults.getState().activeIndex);
          nav.goBack();
        },
      },
    ]);

  const addressRow = (title: string, value: React.ReactNode, action: string | React.ReactElement | null, last?: boolean, sub?: string, warn?: boolean) => (
    <View style={[styles.block, !last && styles.rowDivider]}>
      <View style={styles.blockHead}>
        <Text style={styles.key}>{title}</Text>
        {typeof action === 'string' ? <CopyButton address={action} size={17} /> : action}
      </View>
      {value}
      {sub ? <Text style={[styles.rowSub, warn && styles.warn]}>{sub}</Text> : null}
    </View>
  );
  const full = (a: string) => (
    <Text style={styles.addr} selectable>
      {asShown(a)}
    </Text>
  );

  const link = (title: string, onPress: () => void, last: boolean) => (
    <Pressable style={({pressed}) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button">
      <Text style={styles.key}>{title}</Text>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );

  // The wallet is its multisig's only until it moves on to another owner.
  const ownedBySafe = !!safe && !(known && known.toLowerCase() !== safe.toLowerCase());
  // As every network has it; until that is read, as this one does.
  const signs = quorum ? (quorum === 'mixed' ? undefined : `${quorum.threshold}/${quorum.owners}`) : typeof multisig === 'string' ? undefined : `${multisig.threshold}/${multisig.owners.length}`;
  const ownKey = smart && !v.safe && !v.watch && !to;
  /** Who owns the smart wallet, at the top of its owner's group. */
  const ownerRow = (alone?: boolean) =>
    addressRow(
      t(v.safe ? 'mobile.walletdetail.owner_multisig' : 'mobile.walletdetail.owner'),
      owner === 'reading' && address ? (
        <ActivityIndicator color={c.subtext} style={styles.spin} />
      ) : known ? (
        full(known)
      ) : (
        <Text style={styles.rowSub}>{t('mobile.walletdetail.owner_failed')}</Text>
      ),
      known,
      !!alone,
      to ? t('mobile.vaults.transferred_to', {address: asShown(to)}) : undefined,
      true,
    );

  // Changing it takes the key that owns it, on the network in front.
  const canChangeOwner = ownKey && !!listed && network === current && !isTronNetwork(network) && isOwnKey(known, base);
  /**
   * Open the page that makes it a multisig. It acts on the wallet in front, so this one is put there
   * first, asked before: handing over whichever other wallet was in front could not be undone.
   */
  const makeMultisig = () => {
    if (useVaults.getState().activeIndex === listed!.index) return nav.navigate('MakeMultisig');
    Alert.alert(t('mobile.walletdetail.switch_title', {name: listed!.name || label}), t('mobile.walletdetail.switch_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.walletdetail.switch'),
        onPress: () => {
          useWallet.getState().selectVault(listed!.index);
          // Its own network came with it: back on the one this page is about, where it will change hands.
          actOn(network);
          // Not selected (no key address yet): never go on with another wallet in front.
          if (useVaults.getState().activeIndex === listed!.index) nav.navigate('MakeMultisig');
        },
      },
    ]);
  };

  /** An owner's own private key, on the page that shows it behind Face ID. */
  const showKey = (o: Address) => {
    const k = keyOnPhone(o);
    if (!k) return;
    nav.navigate('ExportPrivateKey', k.phrase === IMPORTED_SECTION ? {address: k.address, imported: k.address} : {address: k.address, phrase: k.phrase, account: k.index});
  };

  /** The multisig that owns it: its address, how many must sign, every owner, and the page that changes them. */
  const multisigGroup = (at: Address) => {
    const read = typeof multisig === 'string' ? null : multisig;
    // That page works on the network in front.
    const canManage = !!read && network === current;
    const mine = read ? ownersOnPhone(read.owners).map((o) => o.toLowerCase()) : [];
    const isMine = (o: Address) => mine.includes(o.toLowerCase());
    // The ones this phone can sign as come first.
    const owners = read ? [...read.owners.filter(isMine), ...read.owners.filter((o) => !isMine(o))] : [];
    return (
      <SettingsGroup>
        {ownerRow()}
        {read ? (
          <View style={[styles.row, styles.rowDivider]} accessible accessibilityLabel={t('mobile.safe.threshold_of', {n: read.threshold, total: read.owners.length})}>
            <Text style={styles.key}>{t('mobile.safemode.threshold_title')}</Text>
            <Text style={[styles.value, styles.nameText]}>{`${read.threshold}/${read.owners.length}`}</Text>
          </View>
        ) : null}
        {read
          ? owners.map((o, i) => (
              <Pressable
                key={o}
                style={({pressed}) => [styles.ownerRow, (canManage || i < owners.length - 1) && styles.rowDivider, pressed && styles.pressed]}
                disabled={!isMine(o)}
                onPress={() => showKey(o)}
                accessibilityRole={isMine(o) ? 'button' : undefined}
                accessibilityHint={isMine(o) ? t('mobile.phrases.show_key') : undefined}>
                <View style={styles.ownerText}>
                  {full(o)}
                  {isMine(o) ? <Text style={styles.onPhone}>{t('mobile.safemode.on_phone')}</Text> : null}
                </View>
                <CopyButton address={o} size={17} />
                {isMine(o) ? <Text style={styles.chev}>›</Text> : null}
              </Pressable>
            ))
          : null}
        {canManage ? link(t('mobile.walletdetail.manage_owners'), () => nav.navigate('ManageMultisig', {safe: at, payer: v.signer}), true) : null}
        {multisig === 'reading' ? (
          <View style={styles.block}>
            <ActivityIndicator color={c.subtext} style={styles.spin} />
          </View>
        ) : null}
        {multisig === 'missing' ? (
          <View style={styles.block}>
            <Text style={styles.rowSub}>{t('mobile.safemode.not_here', {network: networkLabel(network, t)})}</Text>
          </View>
        ) : null}
        {multisig === 'failed' ? (
          <Pressable style={({pressed}) => [styles.row, pressed && styles.pressed]} onPress={() => void readMultisig()} accessibilityRole="button">
            <Text style={[styles.rowSub, styles.ownerText]}>{t('mobile.walletdetail.owner_failed')}</Text>
            <Text style={styles.retry}>{t('vault.retry')}</Text>
          </Pressable>
        ) : null}
      </SettingsGroup>
    );
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      <SettingsGroup>
        {/* Its name, and the pencil right after it. A smart wallet's is the user's own, changed in a
            dialog; cleared, it goes back to its number. Normal wallets go by their number. Android has
            no such dialog: typed in the row. */}
        <Pressable
          style={({pressed}) => [styles.row, styles.nameRow, styles.rowDivider, pressed && styles.pressed]}
          disabled={!editable || Platform.OS !== 'ios'}
          onPress={editName}
          accessibilityRole={editable ? 'button' : undefined}
          accessibilityHint={editable ? t('mobile.payments.edit_name') : undefined}>
          {editable && Platform.OS !== 'ios' ? (
            <TextInput
              style={styles.nameInput}
              value={draft}
              onChangeText={(x) => {
                setDraft(x);
                rename(listed!.index, x);
              }}
              placeholder={label}
              placeholderTextColor={c.subtext}
              returnKeyType="done"
              maxLength={40}
              accessibilityLabel={t('mobile.payments.edit_name')}
            />
          ) : (
            <Text style={styles.name} numberOfLines={1}>
              {given ?? (listed?.name && smart ? listed.name : label)}
            </Text>
          )}
          {editable ? <PencilIcon color={c.subtext} size={16} /> : null}
          {v.watch ? <WatchMark size={16} /> : null}
          {quorum || ownedBySafe ? (
            <View style={styles.atEnd}>
              <MultisigTag numbers={signs} />
            </View>
          ) : null}
        </Pressable>
        {addressRow(
          t('mobile.walletdetail.address'),
          // Not to be copied: Receive, which says the network it is for, is how it is given out.
          address ? <Text style={styles.addr}>{asShown(address)}</Text> : <Text style={styles.rowSub}>{t('mobile.settings.vault_unlock_first')}</Text>,
          paid ? <WalletQr of={paid} size={20} /> : null,
          true,
          elsewhere ? networkLabel(network, t) : from ? t('mobile.vaults.transferred_from', {address: asShown(from)}) : undefined,
        )}
      </SettingsGroup>

      {/* Its owner: a multisig with its owners; one it was transferred to, alone; or this phone's key,
          with where that key comes from. */}
      {ownedBySafe ? multisigGroup(safe!) : smart && !ownKey && !(v.watch && !known) ? <SettingsGroup>{ownerRow(true)}</SettingsGroup> : null}

      {v.watch ? null : (
      <SettingsGroup>
        {ownKey ? ownerRow() : null}
        {/* A phrase's opens every wallet of it; a key imported on its own has no others. */}
        <Pressable
          style={({pressed}) => [styles.row, (!!path || canChangeOwner) && styles.rowDivider, pressed && styles.pressed]}
          disabled={!!v.imported}
          onPress={() => nav.navigate('PhraseAddresses', {phrase: phraseOf(v), kind})}
          accessibilityRole={v.imported ? undefined : 'button'}>
          <Text style={styles.key}>{t('mobile.walletdetail.source')}</Text>
          <View style={styles.right}>
            <Text style={styles.value}>{t(v.imported ? 'mobile.walletdetail.from_key' : 'mobile.walletdetail.from_phrase')}</Text>
            {phrase ? <Text style={styles.rowSub}>{phraseLabel(phrase, (n) => t('mobile.phrases.phrase_n', {n}))}</Text> : null}
          </View>
          {v.imported ? null : <Text style={styles.chev}>›</Text>}
        </Pressable>
        {path ? (
          <View style={[styles.row, canChangeOwner && styles.rowDivider]}>
            {/* A smart wallet has no path: this is its owner's key's. Transferred away, no longer the owner's. */}
            <Text style={styles.key}>{t(smart && !to ? 'mobile.walletdetail.owner_path' : 'mobile.walletdetail.path')}</Text>
            <Text style={styles.value}>{hdPathName(path, t)}</Text>
          </View>
        ) : null}
        {canChangeOwner ? link(t('mobile.walletdetail.make_multisig'), makeMultisig, true) : null}
      </SettingsGroup>
      )}

      {/* Each opens its own page, where nothing shows until Face ID passes. */}
      {path || keyAddress ? (
        <SettingsGroup>
          {path ? link(t('mobile.walletdetail.backup_phrase'), () => nav.navigate('VaultRecoveryPhrase', {phrase: phraseOf(v)}), !keyAddress) : null}
          {keyAddress
            ? link(
                t('mobile.walletdetail.backup_key'),
                () =>
                  nav.navigate(
                    'ExportPrivateKey',
                    v.imported ? {address: keyAddress, imported: keyAddress} : {address: keyAddress, phrase: phraseOf(v), account: keyIndexOf(v)},
                  ),
                true,
              )
            : null}
        </SettingsGroup>
      ) : null}

      {listed && (smart || address) ? (
        <SettingsGroup>
          <View style={styles.row}>
            <Text style={styles.key}>{t('mobile.walletdetail.pin')}</Text>
            <Switch value={pinned} onValueChange={(on) => (smart ? pinVault(listed.index, on) : pinWallet(address!, on))} />
          </View>
        </SettingsGroup>
      ) : null}
      {movedIn ? (
        <SettingsGroup>
          <Pressable
            style={({pressed}) => [styles.row, pressed && styles.pressed]}
            onPress={() => {
              moveOut(own!);
              showToast('success', t('mobile.walleticon.moved_out'));
              nav.goBack();
            }}
            accessibilityRole="button">
            <Text style={styles.key}>{t('mobile.walleticon.move_out')}</Text>
          </Pressable>
        </SettingsGroup>
      ) : null}
      {importedKey ? (
        <SettingsGroup>
          <Pressable
            style={({pressed}) => [styles.row, pressed && styles.pressed]}
            onPress={() => void confirmDeleteKey(importedKey, t, () => nav.goBack())}
            accessibilityRole="button">
            <Text style={[styles.key, styles.danger]}>{t('mobile.phrases.key_delete')}</Text>
          </Pressable>
        </SettingsGroup>
      ) : null}
      {listed && (smart || address) ? (
        <SettingsGroup>
          {/* As swiping it off the list does. The last smart wallet stays. Always the page's last. */}
          <Pressable
            style={({pressed}) => [styles.row, lastOne && styles.off, pressed && styles.pressed]}
            disabled={lastOne}
            onPress={v.watch ? onStop : onHide}
            accessibilityRole="button"
            accessibilityState={{disabled: lastOne}}>
            <Text style={[styles.key, styles.danger, styles.centered]}>{t(v.watch ? 'mobile.watch.remove' : 'mobile.walletdetail.hide')}</Text>
          </Pressable>
        </SettingsGroup>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    settings: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
    key: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    value: {color: c.subtext, fontSize: 15, textAlign: 'right', flexShrink: 1},
    right: {flex: 1, alignItems: 'flex-end', gap: 3},
    nameText: {flex: 1},
    nameRow: {justifyContent: 'flex-start', gap: 8},
    name: {color: c.text, fontSize: 17, fontWeight: '600', flexShrink: 1},
    atEnd: {marginLeft: 'auto', flexShrink: 0},
    nameInput: {flexShrink: 1, color: c.text, fontSize: 17, fontWeight: '600', padding: 0},
    block: {paddingVertical: 14, paddingHorizontal: 16, gap: 6},
    blockHead: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
    addr: {color: c.subtext, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
    ownerRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16},
    ownerText: {flex: 1, gap: 4},
    onPhone: {color: c.success, fontSize: 12, fontWeight: '600'},
    retry: {color: c.accent, fontSize: 15, fontWeight: '600'},
    danger: {color: c.danger},
    warn: {color: c.warning},
    centered: {flex: 1, textAlign: 'center'},
    off: {opacity: 0.4},
    spin: {alignSelf: 'flex-start'},
    pressed: {opacity: 0.6},
  });
