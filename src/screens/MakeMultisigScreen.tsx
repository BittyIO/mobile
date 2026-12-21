import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Alert, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {StackActions, useFocusEffect, useNavigation} from '@react-navigation/native';
import {getAddress, isAddress, type Address, type Hex} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {VAULT_OWNERSHIP_ABI} from '@/core/abi';
import {networkLabel} from '@/core/network-store';
import {IMPORTED_SECTION, keyIndexOf, phraseOf, useVaults, type VaultRef} from '@/core/vault-store';
import {asShown, shortAddress} from '@/core/format';
import {ClearBtn} from '@/components/ClearBtn';
import {getLockLevel, getPendingChanges, getRiskConfig} from '@/vault/risk';
import {cancelOwnershipTransfer} from '@/vault/ownership';
import {
  acceptAsMultisig,
  deployHandoverSafe,
  feeUsd,
  planHandover,
  safeDeployed,
  savedHandover,
  saveHandover,
  startHandover,
  type Handover,
} from '@/vault/multisig-handover';
import {getSafeMessage, SafeSignaturePending, type SafeMessageStatus} from '@/vault/safe';
import {finishSafeMessage} from '@/vault/safe-finish';
import {Button} from '@/components/Button';
import {PendingRow} from '@/components/PendingRow';
import {SettingsGroup, makeSettingsStyles} from '@/components/SettingsRow';
import {showToast} from '@/components/Toast';
import {useVaultWrite} from '@/components/useVaultWrite';
import {CopyButton} from '@/components/CopyButton';
import {ScanButton} from '@/components/ScanIcon';
import {QrScanner} from '@/components/QrScanner';
import * as keyring from '@/wallet/keyring';
import {isOwnKey, unlockOwnKey} from '@/wallet/rotation';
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

/** A hash alone does not mean the receiving Safe owns the wallet. A missing receipt or owner read
 * stays uncertain, so checking again never submits a second acceptance. */
async function acceptanceStatus(network: Network, vault: Address, safe: Address, hash: Hex, wait: boolean): Promise<'confirmed' | 'reverted' | 'not-owner' | 'uncertain'> {
  const client = publicClientFor(network);
  try {
    const receipt = wait
      ? await client.waitForTransactionReceipt({hash, timeout: 30_000})
      : await client.getTransactionReceipt({hash});
    if (receipt.status !== 'success') return 'reverted';
    // The receipt and a latest-state read can come from different RPC nodes. Pin the first owner
    // read to the receipt block so a lagging node cannot make an executed acceptance look absent.
    const ownerAtReceipt = await client.readContract({address: vault, abi: VAULT_OWNERSHIP_ABI, functionName: 'owner', blockNumber: receipt.blockNumber});
    const owner = await client.readContract({address: vault, abi: VAULT_OWNERSHIP_ABI, functionName: 'owner'});
    if (owner.toLowerCase() === safe.toLowerCase()) return 'confirmed';
    // viem's wait can return a replacement transaction's successful receipt. It did not confirm
    // this acceptance; a genuinely successful acceptance with no Safe owner also needs fresh
    // signatures, because the old ForwardRequest nonce may have been consumed.
    if (receipt.transactionHash.toLowerCase() !== hash.toLowerCase() || ownerAtReceipt.toLowerCase() !== safe.toLowerCase()) return 'not-owner';
    // It owned the vault at the receipt block but a current read disagrees: keep checking rather
    // than selecting a wallet that the Safe may no longer control.
    return 'uncertain';
  } catch {
    return 'uncertain';
  }
}

/**
 * Settings › Security › Multisig — make a smart wallet one key owns a multisig's (vault/multisig-handover).
 *
 * The other owners' addresses (any number) and how many of all the owners must sign; one confirm,
 * with what the smart wallet pays. Then, while the handover waits out the timelock, the multisig it
 * goes to with a ring and Cancel; when it has run, Accept — at once with one signature needed, or
 * filed for the other owners, shown here until they have signed, then Finish. Done, the smart wallet
 * is the multisig's on this phone too (its entry on the wallet list), and every page signs for it
 * through the multisig.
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
  const [acceptStatus, setAcceptStatus] = useState<SafeMessageStatus | null>(null);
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
      h?.acceptMessage
        ? getSafeMessage(network, h.acceptMessage)
            .then(setAcceptStatus)
            .catch(() => setAcceptStatus(null))
        : Promise.resolve(setAcceptStatus(null)),
    ]).catch(() => undefined);
    if (h?.acceptTx) {
      const status = await acceptanceStatus(network, vault, h.safe, h.acceptTx, false);
      if (status === 'confirmed') setOwner(h.safe);
      if (status === 'reverted') {
        const retry = {...h, acceptTx: undefined};
        saveHandover(network, vault, retry);
        setHandover(retry);
        setError(t('vault.tx_failed'));
      }
      if (status === 'not-owner') {
        const retry = {...h, acceptTx: undefined, acceptMessage: undefined};
        saveHandover(network, vault, retry);
        setHandover(retry);
        setAcceptStatus(null);
        setError(t('mobile.multisigsetup.not_accepted'));
      }
    }
  }, [vault, network, t]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const [refreshing, setRefreshing] = useState(false);
  const onPull = () => {
    setRefreshing(true);
    return load().finally(() => setRefreshing(false));
  };

  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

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
      nav.dispatch(StackActions.popToTop());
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

  const onAccept = async () => {
    if (!vault || !stable || !handover) return;
    setError(null);
    setWorking(true);
    try {
      const device =
        me.index === undefined || me.phrase === IMPORTED_SECTION ? await keyring.unlockImported(me.address) : await unlockOwnKey(me.index, me.phrase ?? keyring.MAIN_PHRASE, me.address);
      if (!device) return;
      const hash = await acceptAsMultisig({
        device,
        vault,
        network,
        safe: handover.safe,
        stableCoin: stable.address,
      });
      const submitted = {...handover, acceptTx: hash};
      saveHandover(network, vault, submitted);
      setHandover(submitted);
      const status = await acceptanceStatus(network, vault, handover.safe, hash, true);
      if (status === 'confirmed') done(handover.safe);
      if (status === 'reverted') {
        saveHandover(network, vault, handover);
        setHandover(handover);
        setError(t('vault.tx_failed'));
      }
      if (status === 'not-owner') {
        const retry = {...handover, acceptTx: undefined, acceptMessage: undefined};
        saveHandover(network, vault, retry);
        setHandover(retry);
        setAcceptStatus(null);
        setError(t('mobile.multisigsetup.not_accepted'));
      }
    } catch (e) {
      if (e instanceof SafeSignaturePending) {
        const h = {...handover, acceptMessage: e.status.messageHash};
        saveHandover(network, vault, h);
        setHandover(h);
        setAcceptStatus(e.status);
        showToast('success', e.message);
      } else {
        setError(String((e as Error)?.message ?? e));
      }
    } finally {
      setWorking(false);
    }
  };

  const onFinish = async () => {
    if (!vault || !handover || !acceptStatus) return;
    setError(null);
    setWorking(true);
    try {
      const result = await finishSafeMessage(network, acceptStatus);
      if (result.kind !== 'tx') throw new Error('Expected an ownership transaction');
      const submitted = {...handover, acceptTx: result.hash};
      saveHandover(network, vault, submitted);
      setHandover(submitted);
      const status = await acceptanceStatus(network, vault, handover.safe, result.hash, true);
      if (status === 'confirmed') done(handover.safe);
      if (status === 'reverted') {
        saveHandover(network, vault, handover);
        setHandover(handover);
        setError(t('vault.tx_failed'));
      }
      if (status === 'not-owner') {
        const retry = {...handover, acceptTx: undefined, acceptMessage: undefined};
        saveHandover(network, vault, retry);
        setHandover(retry);
        setAcceptStatus(null);
        setError(t('mobile.multisigsetup.not_accepted'));
      }
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      setWorking(false);
    }
  };

  const onRecover = () => {
    if (!vault || !handover?.acceptTx) return;
    Alert.alert(t('mobile.multisigsetup.recover'), t('mobile.multisigsetup.recover_warning'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.multisigsetup.restart_acceptance'),
        onPress: async () => {
          setWorking(true);
          setError(null);
          try {
            // A receipt may have arrived since the alert opened. Never discard a confirmed handover.
            const h = savedHandover(network, vault);
            if (!h?.acceptTx || h.acceptTx !== handover.acceptTx) return;
            const status = await acceptanceStatus(network, vault, h.safe, h.acceptTx, false);
            if (status === 'confirmed') return done(h.safe);
            if (status === 'reverted') {
              const retry = {...h, acceptTx: undefined};
              saveHandover(network, vault, retry);
              setHandover(retry);
              setError(t('vault.tx_failed'));
              return;
            }
            if (status === 'not-owner') {
              const retry = {...h, acceptTx: undefined, acceptMessage: undefined};
              saveHandover(network, vault, retry);
              setHandover(retry);
              setAcceptStatus(null);
              setError(t('mobile.multisigsetup.not_accepted'));
              return;
            }
            const latestOwner = await publicClientFor(network).readContract({address: vault, abi: VAULT_OWNERSHIP_ABI, functionName: 'owner'});
            if (latestOwner.toLowerCase() === h.safe.toLowerCase()) return done(h.safe);
            setOwner(latestOwner);
            // A missing receipt can still arrive. This explicit choice only releases the UI; it
            // never submits another transaction. A new acceptance also needs new Safe signatures:
            // the old ForwardRequest's nonce may already have been consumed.
            const retry = {...h, acceptTx: undefined, acceptMessage: undefined};
            saveHandover(network, vault, retry);
            setHandover(retry);
            setAcceptStatus(null);
          } catch {
            setError(t('mobile.multisigsetup.recover_unreadable'));
          } finally {
            setWorking(false);
          }
        },
      },
    ]);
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
  const matured = !!pending && now >= pending.at + timelock;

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

      {handover && (ours || handover.acceptTx) ? (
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
                onCancel={acceptStatus ? undefined : cancel}
                cancelling={busy === 'cancel'}
                cancelDisabled={!ready || working}
                onMatured={() => void load()}
                last
              />
            </SettingsGroup>
          ) : null}
          {handover.acceptTx ? (
            <View style={styles.card}>
              <Text style={styles.hint}>{t('vault.confirming')}</Text>
              <Button title={t('mobile.multisigsetup.check_status')} onPress={onPull} loading={refreshing} disabled={refreshing || working} />
              <Button title={t('mobile.multisigsetup.recover')} onPress={onRecover} disabled={refreshing || working} />
            </View>
          ) : !deployed ? (
            <View style={styles.card}>
              <Text style={styles.hint}>{t('mobile.multisigsetup.deploy_hint', {network: net})}</Text>
              <Button title={t('mobile.multisigsetup.deploy_retry')} onPress={onDeploy} loading={working} disabled={working} />
            </View>
          ) : acceptStatus ? (
            <View style={styles.card}>
              <Text style={styles.hint}>
                {t('mobile.multisigsetup.waiting', {
                  have: acceptStatus.signers.length,
                  need: acceptStatus.threshold,
                })}
              </Text>
              <Button title={t('mobile.multisigsetup.finish')} onPress={onFinish} loading={working} disabled={working || !acceptStatus.ready} />
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.hint}>{t('mobile.multisigsetup.accept_hint')}</Text>
              <Button title={t('mobile.multisigsetup.accept')} onPress={onAccept} loading={working} disabled={working || !matured || !ready} />
            </View>
          )}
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
    banner: {padding: 14, borderRadius: 14, backgroundColor: c.dangerSoft},
    bannerText: {color: c.danger, fontSize: 14, lineHeight: 20},
    pressed: {opacity: 0.6},
  });
