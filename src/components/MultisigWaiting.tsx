import React, {useEffect, useState} from 'react';
import {ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, View} from 'react-native';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {decodeFunctionData, formatUnits, parseAbi, type Address, type Hex} from 'viem';
import type {RootStackParamList} from '@/App';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {showTx} from '@/components/Toast';
import type {VaultRef} from '@/core/vault-store';
import {publicClientFor, type Network} from '@/core/chain';
import {FORWARDER_ABI} from '@/core/abi';
import {networkLabel} from '@/core/network-store';
import {actOn, useNamesNetwork} from '@/core/network-view';
import {assetMeta} from '@/core/assets';
import {displaySymbol, fmtNum, shortAddress} from '@/core/format';
import {cosign, fetchSafe, listSafeMessages, listSafeWaiting, refuseSafeMessage, type SafeMessageStatus} from '@/vault/safe';
import {finishSafeMessage} from '@/vault/safe-finish';
import {ownerVaultAddress} from '@/vault/read';
import {MMKV} from 'react-native-mmkv';
import {create} from 'zustand';
import {describeOwnerChange, ownersOnPhone} from '@/vault/safe-owners';
import {pickOwner} from '@/vault/owner-pick';
import {describeActions} from '@/vault/tx-actions';
import {usePending} from '@/vault/pending';
import {needsThisPhone, readWaiting} from '@/vault/waiting';
import {safeDeviceKey} from '@/wallet/store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

type T = ReturnType<typeof useT>['t'];

// The vault writes this app makes (core/abi), so a co-owner sees what they sign rather than a
// selector. Anything else is shown as unrecognised, which is itself the warning.
const KNOWN_CALLS = parseAbi([
  'function send(address recipient,address asset,uint256 amount,address[] withdrawProtocols,uint256[] withdrawAmounts)',
  'function batchSend(address[] recipients,address[] assets,uint256[] amounts,address[][] withdrawProtocols,uint256[][] withdrawAmounts)',
  'function sendToWhitelistedRecipient(uint256 id,address asset,uint256 amount,address[] withdrawProtocols,uint256[] withdrawAmounts)',
  'function addWhitelistedRecipient(address recipient)',
  'function removeWhitelistedRecipients(uint256[] ids)',
  'function deposit(address protocol,address asset,uint256 amount)',
  'function withdraw(address protocol,address asset,uint256 amount)',
  'function marketSell(address ammProtocol,address sellToken,uint256 sellAmount,address buyToken,uint256 buyAmountMin,bytes path)',
  'function marketBuy(address ammProtocol,address sellToken,uint256 sellAmountMax,address buyToken,uint256 buyAmount,bytes reversedPath)',
  'function updateAssets(address[] addAssets,address[] removeAssets)',
  'function updateProtocols(address[] addProtocols,address[] removeProtocols)',
  'function upgradeProtocol(address protocol,address newImplementation)',
  'function upgrade(address newImpl)',
  'function useBittyAllowList(bool use)',
  'function setStableCoinAsGas(address[] stableCoins,uint64 dailyLimit,uint64 maxFeePerOp)',
  'function disableStableCoinAsGas()',
  'function setTokenAsGas(address[] assets,uint64 dailyLimit,uint64 maxFeePerOp)',
  'function setTokenAsGas(address[] assets,uint64 dailyLimit)',
  'function disableTokenAsGas()',
  'function setAssetManager(address assetManager,uint64 expiresAt,uint32 permissions)',
  'function emergencyLock()',
  'function unlock()',
  'function foreverLock(uint256 escapeRecipientId)',
  'function wrapNative()',
  'function autoYield(address asset)',
  'function approveIntentRelayer(address intentProtocol,address token)',
  'function approveIntentSpender(address intentProtocol,address token)',
  'function cancelIntentOrders(address intentProtocol,bytes[] orderUids)',
  'function multicall(bytes[] data)',
]);

const amount = (network: Network, token: string, raw: unknown) => {
  const meta = assetMeta(network, token as Address);
  return `${fmtNum(Number(formatUnits(BigInt(String(raw)), meta.decimals)))} ${displaySymbol(meta.symbol)}`;
};

/** One readable line per vault call in a forwarder request's calldata. */
function describeCall(network: Network, data: Hex, t: T): string[] {
  try {
    const {functionName, args = []} = decodeFunctionData({abi: KNOWN_CALLS, data});
    const a = args as readonly unknown[];
    if (functionName === 'multicall') return (a[0] as Hex[]).flatMap((d) => describeCall(network, d, t));
    const to = (x: unknown) => shortAddress(String(x));
    switch (functionName) {
      case 'send':
        return [`${t('vault.send')} ${amount(network, String(a[1]), a[2])} → ${to(a[0])}`];
      case 'sendToWhitelistedRecipient':
        return [`${t('vault.send')} ${amount(network, String(a[1]), a[2])}`];
      case 'batchSend':
        return (a[0] as readonly string[]).map((r, i) => `${t('vault.send')} ${amount(network, String((a[1] as readonly string[])[i]), (a[2] as readonly bigint[])[i])} → ${to(r)}`);
      case 'marketSell':
        return [`${t('vault.market_trade')}: ${amount(network, String(a[1]), a[2])} → ≥ ${amount(network, String(a[3]), a[4])}`];
      case 'marketBuy':
        return [`${t('vault.market_trade')}: ≤ ${amount(network, String(a[1]), a[2])} → ${amount(network, String(a[3]), a[4])}`];
    }
    // Everything else as the history names it, from the same decoded call; the bare function name
    // when the history has no words for it. Never the raw arguments: a path or calldata is a wall of hex.
    const item = KNOWN_CALLS.find((f) => f.type === 'function' && f.name === functionName);
    const named: Record<string, string | string[]> = {};
    const flat = (x: unknown): string | string[] => (Array.isArray(x) ? x.map((y) => String(y)) : String(x));
    (item && 'inputs' in item ? item.inputs : []).forEach((inp, i) => {
      named[inp.name || `arg${i}`] = flat(a[i]);
    });
    const lines = describeActions([{name: functionName, args: named}], network, t, undefined);
    const extra = functionName === 'deposit' || functionName === 'withdraw' ? [amount(network, String(a[1]), a[2])] : [];
    return lines.length ? [...lines, ...extra] : [functionName];
  } catch {
    return [t('mobile.safe.unknown_call', {selector: data.slice(0, 10)})];
  }
}

/** What a waiting request does, in a line or two. */
function describe(network: Network, s: SafeMessageStatus, t: T): string[] {
  const m = s.typedData.message;
  switch (s.primaryType) {
    case 'ForwardRequest':
      return describeCall(network, m.data as Hex, t);
    case 'Activation':
      return [`${amount(network, String(m.stableCoinAddress), m.feeAmount)}`];
    case 'VaultOrder':
    case 'Order': {
      const o = (s.primaryType === 'VaultOrder' ? m.order : m) as Record<string, unknown>;
      return [`${amount(network, String(o.sellToken), o.sellAmount)} → ${amount(network, String(o.buyToken), o.buyAmount)}`];
    }
    case 'TwapOrder':
      return [
        `${String(m.numParts)} × ${amount(network, String(m.sellToken), m.sellAmountPerPart)} → ≥ ${amount(network, String(m.buyToken), m.buyAmountPerPart)}`,
        t('mobile.safe.twap_late'),
      ];
    case 'SafeTx': {
      const ch = describeOwnerChange(s);
      if (!ch) return [];
      if (ch.kind === 'add') return [t('mobile.safe.change_add', {address: shortAddress(ch.owner), n: ch.threshold})];
      if (ch.kind === 'remove') return [t('mobile.safe.change_remove', {address: shortAddress(ch.owner), n: ch.threshold})];
      return [t('mobile.safe.change_threshold', {n: ch.threshold})];
    }
    default:
      return [];
  }
}

/**
 * Whether a request can still run, from the chain: a forwarder request is spent the moment its
 * nonce is (it ran, or another request for the vault ran first), and anything past its expiry is
 * dead whoever signs it.
 */
async function liveness(network: Network, s: SafeMessageStatus): Promise<'live' | 'stale' | 'expired'> {
  if (s.expiresAt !== null && s.expiresAt <= Date.now() / 1000) return 'expired';
  // Finished on this phone: gone at once, before the chain (or CoW) shows it.
  if (isFinished(s)) return 'stale';
  // An activation is done once the vault exists.
  if (s.primaryType === 'Activation') {
    try {
      const code = await publicClientFor(network).getCode({address: ownerVaultAddress(s.safe, network)});
      return code && code !== '0x' ? 'stale' : 'live';
    } catch {
      return 'live';
    }
  }
  if (s.primaryType !== 'ForwardRequest') return 'live';
  const m = s.typedData.message;
  try {
    const nonce = (await publicClientFor(network).readContract({
      address: s.typedData.domain.verifyingContract,
      abi: FORWARDER_ABI,
      functionName: 'nonceFor',
      args: [m.from as Address, m.to as Address],
    })) as bigint;
    return nonce === BigInt(String(m.nonce)) ? 'live' : 'stale';
  } catch {
    return 'live'; // unknown: let the relay decide
  }
}

/** Requests this phone finished, by message hash: hidden from the list and the badge from then on. */
const finished = new MMKV({id: 'bitty.multisig-finished'});
const isFinished = (s: SafeMessageStatus) => !!finished.getBoolean(s.messageHash.toLowerCase());

/** A request, with the multisig's owners on its network: whom it can still wait for. */
type Row = SafeMessageStatus & {owners: Address[]};

/** Fails where the owners cannot be read: whether it waits on this phone is then not known. */
async function withOwners(network: Network, safe: Address, rows: SafeMessageStatus[]): Promise<Row[]> {
  if (!rows.length) return [];
  const {owners} = await fetchSafe(network, safe);
  return rows.map((r) => ({...r, owners}));
}

type WaitingRow = Row & {network: Network};

/** The requests that can still run: spent and expired ones are left out, since nothing can be done with them. */
async function liveRequests(network: Network, safe: Address): Promise<Row[]> {
  // A request its owners refused is cancelled (the API leaves it out too, from when it has refusals).
  const msgs = (await listSafeMessages(network, safe)).filter((m) => !m.refused);
  const live = await Promise.all(msgs.map((m) => liveness(network, m)));
  return withOwners(network, safe, msgs.filter((_, i) => live[i] === 'live'));
}

/** Whether one of this phone's keys is among `who`: those that signed the request, or refused it. */
const anyHere = (here: Address[], who: Address[] = []) => here.some((a) => who.some((x) => x.toLowerCase() === a.toLowerCase()));

/** How many waited on this phone when last read, by multisig and network: the badge is there as soon as the app is. */
const counted = new MMKV({id: 'bitty.multisig-waiting'});
const keyOf = (safe: Address, network: Network) => `${safe.toLowerCase()}:${network}`;

/** What waits, by multisig and network, as last read: the badge and the list are both of this. */
const useWaitingStore = create<{rows: Record<string, Row[]>}>(() => ({rows: {}}));
const onThisPhone = (rows: Row[]) => rows.filter((r) => needsThisPhone(r, ownersOnPhone(r.owners))).length;
const setWaiting = (key: string, rows: Row[]) => {
  counted.set(key, onThisPhone(rows));
  useWaitingStore.setState((s) => ({rows: {...s.rows, [key]: rows}}));
};
/** The newest read of each: an older one still out must not put back what has gone since. */
const newest = new Map<string, number>();
let reads = 0;

/** One request for them all; a network whose owners cannot be read is left out, to be asked alone. */
async function askAll(safe: Address, networks: Network[]) {
  const answer = await listSafeWaiting(networks, safe);
  if (!answer) return null;
  const got = await Promise.all(
    answer.networks.map(({network, messages}) => withOwners(network, safe, messages).then((rows) => ({network, messages: rows}), () => null)),
  );
  return {networks: got.filter((x) => x !== null)};
}

/** Read what waits for `safe` on `networks`; the ones that could not be read, which keep what they had. */
function refreshWaiting(safe: Address, networks: Network[]) {
  const read = ++reads;
  networks.forEach((n) => newest.set(keyOf(safe, n), read));
  return readWaiting<Row>(
    networks,
    {all: () => askAll(safe, networks), one: (network) => liveRequests(network, safe)},
    (network, rows) => {
      const key = keyOf(safe, network);
      if (newest.get(key) === read) setWaiting(key, rows.filter((r) => !isFinished(r)));
    },
  );
}

/** Finished from this phone: off the badge and the list at once, before the chain (or CoW) shows it. */
function markFinished(network: Network, s: Row) {
  finished.set(s.messageHash.toLowerCase(), true);
  const key = keyOf(s.safe, network);
  setWaiting(key, (useWaitingStore.getState().rows[key] ?? []).filter((r) => r.messageHash !== s.messageHash));
}

const REFRESH_MS = 20_000;

/**
 * Keeps what waits for `safes` read while the page is in view: on arriving, on coming back to the app,
 * when a transaction sent from here settles, and every so often — another owner signs, finishes or
 * refuses on a phone of their own, and nothing tells this one.
 */
function useWaitingRefresh(safes: Address[], networks: Network[], nonce: number): {network: Network; error: string}[] {
  const [failed, setFailed] = useState<{network: Network; error: string}[]>([]);
  const focused = useIsFocused();
  const sending = usePending((s) => s.txs.filter((x) => x.status === 'pending').length);
  const list = `${safes.join(',')}|${networks.join(',')}`;
  useEffect(() => {
    if (!safes.length || !focused) return;
    let live = true;
    const read = () => {
      if (AppState.currentState === 'active') void Promise.all(safes.map((safe) => refreshWaiting(safe, networks))).then((f) => live && setFailed(f.flat()));
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    const sub = AppState.addEventListener('change', read);
    return () => {
      live = false;
      clearInterval(timer);
      sub.remove();
    };
    // `list` is what `safes` and `networks` are, made anew on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, focused, sending, nonce]);
  return failed;
}

/**
 * How many of a multisig vault's requests wait on this phone, on `networks` (those the Overview shows),
 * for the badge on its Transactions: to sign, or signed by enough owners and to be sent. One signed here
 * and waiting on another owner is in the Waiting to sign list, where it can be refused, but is no badge:
 * there is nothing to do about it. 0 for a vault that is not a multisig.
 */
export function useMultisigToSign(vault: VaultRef | undefined, networks: Network[], nonce = 0): number {
  return useMultisigsWaiting(vault ? [vault] : [], networks, nonce)[0]?.toSign ?? 0;
}

/**
 * Of each of `entries` that is a multisig's: how many requests wait on this phone (`toSign`, as
 * {useMultisigToSign} counts), and how many wait at all, on it or on the other owners.
 */
export function useMultisigsWaiting(entries: VaultRef[], networks: Network[], nonce = 0): {entry: VaultRef; toSign: number; waiting: number}[] {
  const its = entries.flatMap((entry) => (entry.safe ? [{entry, safe: entry.safe as Address}] : []));
  useWaitingRefresh(its.map((x) => x.safe), networks, nonce);
  const rows = useWaitingStore((s) => s.rows);
  return its.map(({entry, safe}) => {
    const keys = networks.map((n) => keyOf(safe, n));
    const toSign = keys.reduce((n, key) => n + ((rows[key] && onThisPhone(rows[key])) ?? counted.getNumber(key) ?? 0), 0);
    return {entry, toSign, waiting: Math.max(toSign, keys.reduce((n, key) => n + (rows[key]?.length ?? 0), 0))};
  });
}

/**
 * Transactions › Waiting to sign — for a multisig vault: what its owners still have to sign.
 *
 * Each request is the payload exactly as an owner proposed it (kept by the Bitty API), decoded.
 * This phone adds its signature with Sign; once the threshold is met any owner sends it with
 * Finish, and the relay, activation or order goes out as it would for a single signer. A change to
 * the multisig's own owners is signed on its Owners and threshold page, which this row opens.
 * Requests that can no longer run (spent or expired) are left out: nothing can be done with them.
 * Those of every network on show are here, each signed and sent on its own.
 */
export function MultisigWaiting({vault, networks, reload}: {vault: VaultRef; networks: Network[]; reload: number}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const safe = vault.safe!;
  const failed = useWaitingRefresh([safe], networks, reload);
  const known = useWaitingStore((s) => s.rows);
  const read = networks.filter((n) => known[keyOf(safe, n)]);
  const rows: WaitingRow[] = read.flatMap((network) => known[keyOf(safe, network)].map((r) => ({...r, network})));
  // Those in hand are shown while the rest are read; "nothing waiting" is only said of them all.
  const loading = read.length + failed.filter((f) => !read.includes(f.network)).length < networks.length;
  const error =
    failed.length === 0
      ? null
      : networks.length === 1
        ? failed[0].error
        : t('mobile.home.activity_incomplete', {networks: failed.map((f) => networkLabel(f.network, t)).join(', ')});
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => refreshWaiting(safe, networks);

  const title = (s: SafeMessageStatus) =>
    s.primaryType === 'SafeTx' ? t('mobile.safemode.owners_row') : t(`mobile.safe.kind_${s.primaryType === 'VaultOrder' ? 'Order' : s.primaryType}`);

  const sign = async (s: WaitingRow) => {
    const {network} = s;
    setBusy(s.messageHash);
    const tx = showTx(`${t('mobile.safe.signing')}: ${title(s)}`, network, {broadcast: false});
    try {
      const device = await safeDeviceKey(vault, s.owners, s.signers);
      if (!device) return tx.done();
      await cosign({network, device, status: s});
      tx.success();
      await load();
    } catch (e) {
      // Another owner refused it while this list was open.
      const refused = (e as {reason?: string})?.reason === 'message-refused';
      tx.error(refused ? t('mobile.safe.err_message_refused') : String((e as Error)?.message ?? e));
      if (refused) await load();
    } finally {
      setBusy(null);
    }
  };

  /**
   * Refuse it from this phone: this owner's signature is withdrawn, and once the owners left can no
   * longer reach the threshold — at once in a 2-of-2 — it is cancelled for every owner. Asked first:
   * in a multisig where one refusal cancels, there is no taking it back but proposing it again.
   */
  const refuse = (s: WaitingRow) => {
    const {network} = s;
    Alert.alert(t('mobile.safe.refuse_title'), t('mobile.safe.refuse_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.safe.refuse'),
        style: 'destructive',
        onPress: async () => {
          setBusy(s.messageHash);
          const tx = showTx(`${t('mobile.safe.refusing')}: ${title(s)}`, network, {broadcast: false});
          try {
            const device = await safeDeviceKey(vault, s.owners, s.refusers);
            if (!device) return tx.done();
            await refuseSafeMessage({network, device, status: s});
            tx.success();
            await load();
          } catch (e) {
            tx.error(String((e as Error)?.message ?? e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);
  };

  const finish = async (s: WaitingRow) => {
    const {network} = s;
    setBusy(s.messageHash);
    const onChain = s.primaryType === 'ForwardRequest' || s.primaryType === 'Activation';
    const tx = showTx(`${t('mobile.safe.finishing')}: ${title(s)}`, network, {broadcast: onChain});
    try {
      const out = await finishSafeMessage(network, s);
      markFinished(network, s);
      tx.success(out.kind === 'tx' ? out.hash : undefined);
      await load();
    } catch (e) {
      tx.error(String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.wrap}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {rows.length === 0 ? (
        loading ? (
          <ActivityIndicator color={c.accent} />
        ) : error ? null : (
          <Text style={styles.empty}>{t('mobile.safe.none')}</Text>
        )
      ) : (
        rows.map((s) => {
          const {network} = s;
          const here = ownersOnPhone(s.owners);
          const mine = anyHere(here, s.signers);
          // Another owner's key may be here as well, still to sign.
          const canSign = !!pickOwner(here, vault.signer, s.signers);
          const refusedHere = anyHere(here, s.refusers);
          const working = busy === s.messageHash;
          const ownerChange = s.primaryType === 'SafeTx';
          const action = ownerChange
            ? {label: t('mobile.safe.open'), run: () => {
                // Its page is of the network in front.
                actOn(network);
                nav.navigate('ManageMultisig', {safe});
              }}
            : s.ready
              ? {label: t('mobile.safe.finish'), run: () => finish(s)}
              : canSign
                ? {label: t('mobile.safe.sign'), run: () => sign(s)}
                : null;
          return (
            <View key={`${network}:${s.messageHash}`} style={styles.card}>
              <View style={styles.rowText}>
                <View style={styles.titleLine}>
                  <NetworkMark network={network} />
                  <Text style={styles.rowTitle}>{title(s)}</Text>
                </View>
                {describe(network, s, t).map((line, j) => (
                  <Text key={j} style={styles.rowDetail}>
                    {line}
                  </Text>
                ))}
                <Text style={styles.rowMeta}>
                  {t('mobile.safe.signed', {have: s.signers.length, need: s.threshold})}
                  {mine ? ` · ${t('mobile.safe.you_signed')}` : ''}
                  {s.expiresAt ? ` · ${t('mobile.safe.expires', {when: new Date(s.expiresAt * 1000).toLocaleString()})}` : ''}
                </Text>
                {!s.ready && mine && !canSign ? <Text style={styles.rowMeta}>{t('mobile.safe.waiting')}</Text> : null}
                {s.refusers?.length ? (
                  <Text style={styles.rowMeta}>
                    {t('mobile.safe.refused_count', {n: s.refusers.length})}
                    {refusedHere ? ` · ${t('mobile.safe.you_refused')}` : ''}
                  </Text>
                ) : null}
              </View>
              <View style={styles.actions}>
                {action ? (
                  <Pressable style={({pressed}) => [styles.action, pressed && styles.pressed]} onPress={action.run} disabled={busy !== null}>
                    {working ? <ActivityIndicator color={c.accent} size="small" /> : <Text style={styles.actionText}>{action.label}</Text>}
                  </Pressable>
                ) : null}
                {/* Owner changes are refused on their own page, as they are signed there. */}
                {!ownerChange && !refusedHere ? (
                  <Pressable style={({pressed}) => [styles.action, pressed && styles.pressed]} onPress={() => refuse(s)} disabled={busy !== null}>
                    <Text style={styles.refuseText}>{t('mobile.safe.refuse')}</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

/** Which network a request is on, where more than one is on show. */
function NetworkMark({network}: {network: Network}) {
  return useNamesNetwork(network) ? <NetworkIcon network={network} size={16} /> : null;
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    wrap: {gap: 16},
    empty: {color: c.subtext, fontSize: 14, paddingHorizontal: 4},
    error: {color: c.danger, fontSize: 13, lineHeight: 18},
    card: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.card, borderRadius: 20, padding: 18},
    rowText: {flex: 1, gap: 3},
    titleLine: {flexDirection: 'row', alignItems: 'center', gap: 6},
    rowTitle: {flexShrink: 1, color: c.text, fontSize: 15, fontWeight: '600'},
    rowDetail: {color: c.text, fontSize: 13, lineHeight: 18},
    rowMeta: {color: c.subtext, fontSize: 12, lineHeight: 16},
    action: {minWidth: 72, minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 18, backgroundColor: c.buttonSecondary},
    actionText: {color: c.accent, fontSize: 15, fontWeight: '600'},
    actions: {gap: 8, alignItems: 'stretch'},
    refuseText: {color: c.danger, fontSize: 15, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });
