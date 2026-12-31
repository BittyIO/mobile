import React, {useCallback, useEffect, useState} from 'react';
import {toHome} from '@/core/open-link';
import {PAGE_CARD_RADIUS} from '@/components/SheetCard';
import {ActivityIndicator, Alert, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import {getAddress, isAddress, type Address} from 'viem';
import {isTronNetwork, publicClientFor} from '@/core/chain';
import {VAULT_OWNERSHIP_ABI} from '@/core/abi';
import {networkLabel} from '@/core/network-store';
import {keyIndexOf, phraseOf, useVaults, type VaultRef} from '@/core/vault-store';
import {asShown, shortAddress} from '@/core/format';
import {ClearBtn} from '@/components/ClearBtn';
import {getLockLevel, getPendingChanges, getRiskConfig} from '@/vault/risk';
import {cancelOwnershipTransfer} from '@/vault/ownership';
import {
  deployHandoverSafe,
  feeUsd,
  planHandover,
  safeDeployed,
  savedHandover,
  saveHandover,
  startHandover,
  supportsAutomaticHandover,
  type Handover,
} from '@/vault/multisig-handover';
import {Button} from '@/components/Button';
import {PendingRow} from '@/components/PendingRow';
import {SettingsGroup, makeSettingsStyles} from '@/components/SettingsRow';
import {showToast} from '@/components/Toast';
import {useVaultWrite} from '@/components/useVaultWrite';
import {CopyButton} from '@/components/CopyButton';
import {ScanButton} from '@/components/ScanIcon';
import {QrScanner} from '@/components/QrScanner';
import {isOwnKey} from '@/wallet/rotation';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors, MONO} from '@/theme';

/** This phone's key that owns `v`, the one that becomes one of the multisig's owners. */
function keyOf(v: VaultRef | undefined): {index?: number; address: Address; phrase?: string} | null {
  if (!v || v.safe) return null;
  if (v.imported) {
    const a = v.signer ?? v.owner;
    return a ? {address: a} : null;
  }
  if (v.vault) return v.signer ? {index: v.signerIndex ?? 0, address: v.signer, phrase: phraseOf(v)} : null;
  return v.owner ? {index: keyIndexOf(v), address: v.owner, phrase: phraseOf(v)} : null;
}

/**
 * Settings › Security › Multisig — make a smart wallet one key owns a multisig's (vault/multisig-handover).
 *
 * The other owners' addresses (any number) and how many of all the owners must sign; one confirm,
 * with what the smart wallet pays. Then, while the handover waits out the timelock, the multisig it
 * goes to with a ring and Cancel. Once the timelock ends, the Safe owns the smart wallet automatically.
 * The wallet then appears as a multisig on this phone, and every page signs for it through the Safe.
 */
export function MakeMultisigScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation();
  const active = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  const addSafe = useVaults((s) => s.addSafe);
  const rename = useVaults((s) => s.rename);
  const me = keyOf(active);
  // The key the phone signs with for the wallet in front: what Ownership checks the owner against.
  const signer = useWallet((s) => s.address);

  const [owner, setOwner] = useState<Address | null | undefined>(undefined);
  const [timelock, setTimelock] = useState(0);
  const [pending, setPending] = useState<{
    address: Address;
    at: number;
  } | null>(null);
  const [locked, setLocked] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [deployed, setDeployed] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [others, setOthers] = useState<string[]>(['']);
  const [threshold, setThreshold] = useState(2);
  // The owner row a QR scan fills, while the camera is open.
  const [scanFor, setScanFor] = useState<number | null>(null);
  // The owner row being typed in: it shows the whole address; the others show it short.
  const [editing, setEditing] = useState<number | null>(null);

  const {vault, network, stable, busy, ready, run, runConfirmed, sheet} = useVaultWrite(() => void load());
  const net = networkLabel(network, t);

  const load = useCallback(async () => {
    if (!vault) return;
    const h = savedHandover(network, vault);
    setHandover(h);
    await Promise.all([
      publicClientFor(network)
        .readContract({
          address: vault,
          abi: VAULT_OWNERSHIP_ABI,
          functionName: 'owner',
        })
        .then(setOwner)
        .catch(() => setOwner(null)),
      getRiskConfig(vault, network).then((r) => setTimelock(Number(r.timelock))),
      getPendingChanges(vault, network).then((ps) => {
        const p = ps.find((x) => x.kind === 'newOwner');
        setPending(p && p.kind === 'newOwner' ? {address: p.address, at: Number(p.at)} : null);
      }),
      getLockLevel(vault, network).then((l) => setLocked(l !== 0)),
      h ? safeDeployed(network, h.safe).then(setDeployed) : Promise.resolve(setDeployed(false)),
    ]).catch(() => undefined);
  }, [vault, network]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  // The timelock has run but the wallet is not the Safe's yet: the chain goes by its latest block, which
  // can be some seconds behind the phone's clock. Read again until it is, while the page is in front.
  const settling =
    !!handover &&
    !!pending &&
    pending.at <= now &&
    pending.address.toLowerCase() === handover.safe.toLowerCase() &&
    owner?.toLowerCase() !== handover.safe.toLowerCase();
  useFocusEffect(
    useCallback(() => {
      if (!settling) return;
      const id = setInterval(() => void load(), 4000);
      return () => clearInterval(id);
    }, [settling, load]),
  );

  const [refreshing, setRefreshing] = useState(false);
  const onPull = () => {
    setRefreshing(true);
    return load().finally(() => setRefreshing(false));
  };

  // Once the multisig owns the wallet, it is the multisig's on this phone too: its entry on the list,
  // signed for by this phone's key, and the one in front.
  const done = useCallback(
    (safe: Address) => {
      if (!vault || !me) return;
      const index = addSafe(safe, {index: me.index, address: me.address, phrase: me.phrase}, {vault, network});
      // The same wallet under a new owner: a name the user gave it stays (an unnamed one keeps its
      // "Smart wallet n", see vaultLabel).
      if (active?.name && !useVaults.getState().vaults.find((v) => v.index === index)?.name) rename(index, active.name);
      saveHandover(network, vault, null);
      showToast('success', t('mobile.multisigsetup.done'));
      toHome();
    },
    [vault, me, network, addSafe, rename, active?.name, nav, t],
  );
  useEffect(() => {
    // Not before the Safe is deployed: the handover settles by itself once the timelock passes, and
    // finishing then cleared the saved deploy, leaving the wallet owned by a Safe nobody could deploy.
    if (handover && deployed && owner && owner.toLowerCase() === handover.safe.toLowerCase()) done(handover.safe);
  }, [handover, owner, deployed, done]);

  if (isTronNetwork(network) || !me) {
    return (
      <View style={[styles.container, styles.center]}>
        <Text style={styles.hint}>{t('mobile.multisigsetup.unavailable', {network: net})}</Text>
      </View>
    );
  }
  if (owner === undefined) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator color={c.subtext} />
      </View>
    );
  }

  // The form: the other owners, and how many of all must sign.
  const total = others.length + 1;
  const parsed = others.map((a) => a.trim());
  const isBad = (a: string, i: number) => {
    if (!a) return false;
    if (!isAddress(a)) return true;
    const lc = a.toLowerCase();
    if (lc === me.address.toLowerCase() || lc === vault?.toLowerCase()) return true;
    return parsed.findIndex((x) => x.toLowerCase() === lc) !== i;
  };
  const allValid = parsed.every((a, i) => !!a && !isBad(a, i));
  const n = Math.min(Math.max(1, threshold), total);
  // On one-time keys the owner is this key's current one: still this phone's.
  // Either the entry's key or the phone's signing key, as Ownership counts it: the list's record of
  // the key could lag the one signing, and the button then sat disabled with nothing saying why.
  const isOwner = isOwnKey(owner ?? null, me.address) || isOwnKey(owner ?? null, signer);
  // Why the button is off when the form itself is fine, said under it rather than left to guess.
  const blocked = !allValid
    ? null
    : owner === null
      ? t('mobile.multisigsetup.no_owner')
      : !isOwner
        ? t('mobile.multisigsetup.not_owner', {network: net})
        : null;

  const onStart = async () => {
    if (!vault || !stable || !allValid) return;
    Keyboard.dismiss();
    setError(null);
    setWorking(true);
    let plan;
    try {
      if (!(await supportsAutomaticHandover(vault, network))) throw new Error(t('mobile.multisigsetup.version_required'));
      plan = await planHandover({
        network,
        me: me.address,
        others: parsed.map((a) => getAddress(a)),
        threshold: n,
        coin: stable.address,
      });
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      return;
    } finally {
      setWorking(false);
    }
    Alert.alert(
      t('mobile.multisigsetup.confirm_title'),
      t('mobile.multisigsetup.confirm_body', {
        total,
        n,
        others: total - 1,
        fee: `$${feeUsd(plan.fee, plan.decimals).toFixed(2)}`,
      }),
      [
        {text: t('common.cancel'), style: 'cancel'},
        {
          text: t('mobile.multisigsetup.start'),
          onPress: () => runConfirmed('start', t('mobile.multisigsetup.start'), (b) => startHandover(b, plan)),
        },
      ],
    );
  };

  const onDeploy = async () => {
    if (!vault || !handover) return;
    setError(null);
    setWorking(true);
    try {
      await deployHandoverSafe(network, vault, handover);
      await load();
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setWorking(false);
    }
  };

  const cancel = () =>
    run(
      'cancel',
      t('mobile.vault.cancel_transfer'),
      async (b) => {
        const hash = await cancelOwnershipTransfer(b);
        if (vault) saveHandover(network, vault, null);
        return hash;
      },
      pending?.address,
    );

  // The handover has already settled (the timelock passed): the wallet is the Safe's, deployed or not.
  const settled = !!handover && !!owner && owner.toLowerCase() === handover.safe.toLowerCase();
  const ours = settled || (!!handover && !!pending && pending.address.toLowerCase() === handover.safe.toLowerCase());

  const chips = (count: number, value: number, set: (k: number) => void) => (
    <View style={styles.chips}>
      {Array.from({length: count}, (_, i) => i + 1).map((k) => {
        const on = k === value;
        return (
          <Pressable
            key={k}
            style={({pressed}) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
            onPress={() => set(k)}
            accessibilityRole="radio"
            accessibilityState={{checked: on}}>
            <Text style={[styles.chipText, on && styles.chipTextOn]}>{`${k}/${count}`}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onPull} tintColor={c.text} colors={[c.accent]} />}>
      {error ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{error}</Text>
        </View>
      ) : null}

      {ours && handover ? (
        <>
          <View style={styles.card}>
            <Text style={styles.title}>{t('mobile.multisigsetup.becoming')}</Text>
            <View style={styles.copyLine}>
              <Text style={[styles.addr, styles.copyText]}>{asShown(handover.safe)}</Text>
              <CopyButton address={handover.safe} />
            </View>
            <Text style={styles.hint}>
              {t('mobile.multisigsetup.needs', {
                n: handover.threshold,
                total: handover.owners.length,
              })}
            </Text>
            {handover.owners.map((o) => (
              <Text key={o} style={styles.ownerAddr}>
                {asShown(o)}
              </Text>
            ))}
          </View>
          {pending ? (
            <SettingsGroup label={t('mobile.vault.pending_changes')}>
              <PendingRow
                at={pending.at}
                now={now}
                timelock={timelock}
                title={t('mobile.multisigsetup.pending_title')}
                value={asShown(pending.address)}
                onCancel={cancel}
                cancelling={busy === 'cancel'}
                cancelDisabled={!ready || working}
                onMatured={() => void load()}
                last
              />
            </SettingsGroup>
          ) : null}
          {!deployed ? (
            <View style={styles.card}>
              <Text style={styles.hint}>{t('mobile.multisigsetup.deploy_hint', {network: net})}</Text>
              <Button title={t('mobile.multisigsetup.deploy_retry')} onPress={onDeploy} loading={working} disabled={working} />
            </View>
          ) : null}
        </>
      ) : pending ? (
        <View style={styles.card}>
          <Text style={styles.hint}>{t('mobile.multisigsetup.other_pending')}</Text>
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.title}>{t('mobile.multisigsetup.title')}</Text>
          <Text style={styles.hint}>{t('mobile.multisigsetup.intro')}</Text>
          <Text style={styles.label}>{t('mobile.multisigsetup.others')}</Text>
          {others.map((a, i) => (
            <View key={i} style={styles.otherRow}>
              <View style={[styles.inputWrap, isBad(parsed[i], i) && styles.inputError]}>
                {/* A whole address runs past the row: shown short (0x1234ab…cdef12) unless being
                    edited, so the clear and scan buttons stay in view — as Send does. */}
                <TextInput
                  style={styles.input}
                  numberOfLines={1}
                  value={editing !== i && isAddress(a.trim()) ? shortAddress(a.trim()) : a}
                  onFocus={() => setEditing(i)}
                  onBlur={() => setEditing((e) => (e === i ? null : e))}
                  onChangeText={(v) => setOthers((xs) => xs.map((x, j) => (j === i ? v : x)))}
                  placeholder={t('mobile.safe.other_owner')}
                  placeholderTextColor={c.subtext}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                />
                {a ? <ClearBtn onPress={() => setOthers((xs) => xs.map((x, j) => (j === i ? '' : x)))} /> : null}
                <ScanButton onPress={() => setScanFor(i)} />
              </View>
              {others.length > 1 ? (
                <Pressable
                  onPress={() => setOthers((xs) => xs.filter((_, j) => j !== i))}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('vault.remove')}>
                  <Text style={styles.remove}>{t('vault.remove')}</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          {parsed.some((a, i) => isBad(a, i)) ? <Text style={styles.err}>{t('mobile.multisigsetup.bad_address')}</Text> : null}
          <Pressable onPress={() => setOthers((xs) => [...xs, ''])} hitSlop={6}>
            <Text style={styles.link}>{`＋ ${t('mobile.multisigsetup.add_owner')}`}</Text>
          </Pressable>
          <Text style={styles.label}>{t('mobile.multisigsetup.threshold')}</Text>
          {chips(total, n, setThreshold)}
          <Button
            title={t('mobile.multisigsetup.start')}
            onPress={onStart}
            loading={working || busy === 'start'}
            disabled={!ready || working || !allValid || !isOwner}
            locked={locked}
          />
          {blocked ? <Text style={styles.err}>{blocked}</Text> : null}
        </View>
      )}
      {sheet}
      <QrScanner
        visible={scanFor !== null}
        onClose={() => setScanFor(null)}
        onScan={(address) => {
          const i = scanFor;
          setScanFor(null);
          if (i !== null) setOthers((xs) => xs.map((x, j) => (j === i ? address : x)));
        }}
      />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    center: {alignItems: 'center', justifyContent: 'center', padding: 24},
    body: {padding: 16, gap: 20, paddingBottom: 40},
    card: {backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12},
    title: {color: c.text, fontSize: 17, fontWeight: '600'},
    label: {color: c.subtext, fontSize: 13, fontWeight: '600'},
    copyLine: {flexDirection: 'row', alignItems: 'center', gap: 8},
    copyText: {flex: 1},
    addr: {color: c.text, fontSize: 14, fontFamily: MONO},
    ownerAddr: {color: c.subtext, fontSize: 13, fontFamily: MONO},
    otherRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
    inputWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: c.input,
      borderRadius: 14,
      paddingLeft: 14,
      paddingRight: 6,
      minHeight: 52,
      borderWidth: 1.5,
      borderColor: 'transparent',
    },
    inputError: {borderColor: c.danger},
    input: {
      flex: 1,
      minWidth: 0,
      color: c.text,
      fontSize: 13,
      fontFamily: MONO,
      paddingVertical: 14,
    },
    pill: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: c.accentSoft,
    },
    pillText: {color: c.accent, fontSize: 13, fontWeight: '600'},
    remove: {color: c.danger, fontSize: 14, fontWeight: '600'},
    chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
    chip: {
      minWidth: 64,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 12,
      backgroundColor: c.input,
      borderWidth: 1.5,
      borderColor: 'transparent',
      alignItems: 'center',
    },
    chipOn: {borderColor: c.accent, backgroundColor: c.accentSoft},
    chipText: {color: c.text, fontSize: 16, fontWeight: '600'},
    chipTextOn: {color: c.accent},
    hint: {color: c.subtext, fontSize: 13, lineHeight: 18},
    err: {color: c.danger, fontSize: 13, lineHeight: 18},
    link: {color: c.accent, fontSize: 15, fontWeight: '600'},
    banner: {padding: 14, borderRadius: PAGE_CARD_RADIUS, backgroundColor: c.dangerSoft},
    bannerText: {color: c.danger, fontSize: 14, lineHeight: 20},
    pressed: {opacity: 0.6},
  });
