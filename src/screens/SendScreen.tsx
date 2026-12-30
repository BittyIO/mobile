import {SheetCard} from '@/components/SheetCard';
import {displayAddress, parseAddress} from '@/core/address';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Alert, Keyboard, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View} from 'react-native';
import {ScanButton} from '@/components/ScanIcon';
import {QrScanner} from '@/components/QrScanner';
import {fmtAllowance, fmtWait} from '@/components/riskFormat';
import {usePayeeAdding} from '@/vault/payees';
import {softMessage} from '@/core/soft-errors';
import {SafeAreaView} from 'react-native-safe-area-context';
import {formatUnits, parseUnits, type Address} from 'viem';
import {isPayableAddress} from '@/core/asset-catalog';
import {exceedsMax} from '@/components/AmountInput';
import {useRecipientPick} from '@/core/recipient-pick';
import {useRecipientName, useRecipientNames} from '@/core/recipient-names';
import {TokenIcon} from '@/components/TokenIcon';
import {ClearBtn} from '@/components/ClearBtn';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import Svg, {Circle, Path} from 'react-native-svg';
import {Sheet} from '@/components/Sheet';
import {SettingsGroup} from '@/components/SettingsRow';
import {ConfirmButton} from '@/components/Button';
import {useWatching} from '@/vault/watch-only';
import {showTx} from '@/components/Toast';
import {useWallet} from '@/wallet/store';
import {networkLabel, useNetwork} from '@/core/network-store';
import {actOn, useShowsAll} from '@/core/network-view';
import {useAllHoldings} from '@/vault/all-holdings';
import {isTronNetwork, type Network} from '@/core/chain';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {balanceOfSymbol, balanceReadFailed} from '@/vault/read';
import {useActiveVaultAddress} from '@/core/active-vault';
import {fetchWhitelist, sendToWhitelisted, sendWithWhitelist, type WhitelistedRecipient} from '@/vault/payments';
import {getRiskConfig, readSentToday, RISK_BOUNDS, useAllowancesOff} from '@/vault/risk';
import {BRIDGE_TO_SINCE, NO_LIMIT, versionAtLeast} from '@/vault/capabilities';
import {runningVaultVersion} from '@/vault/vault-abi';
import {plannedVaultUpgrade} from '@/vault/auto-upgrade';
import {PickerSheet} from '@/components/AssetPicker';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {AllNetsIcon} from '@/screens/NewRecipientScreen';
import {useCustomTokens} from '@/vault/custom-tokens';
import {collectFeeFirst, fetchPositionTokens, FeeCollectionFailed, type PositionToken} from '@/vault/position-send';
import {WHITELIST_STATUS} from '@/core/abi';
import type {Position} from '@/vault/positions';
import {isQueuedStake} from '@/vault/lido';

import {useT} from '@/i18n';
import {useColors, useSheetStyles, useStyles, type Colors, MONO} from '@/theme';
import {displaySymbol, fmtNum, fmtShort, asShown, shortAddress} from '@/core/format';
import {quoteRelayFeeUsd, relayGasFor} from '@/vault/fee-quote';
import {useFeeFloor} from '@/vault/useFeeFloor';
import {feeWeth, feeCoinForSpend, reserveHeld, resolveFeeReserve, useWethFeeCoin} from '@/vault/stableCoinAsGas';

import {useAssetCatalog} from '@/core/asset-catalog';
import {worthShowing} from '@/core/prices';
import {usePrices} from '@/vault/usePrices';
import {useCapability} from '@/vault/gate';

/**
 * Where a line's tokens come from: the vault's free balance, its Sky position, its Aave supply, or
 * the stablecoin reserve — the part of the free balance the Network fee page sets aside for fees,
 * shown as its own line so spending it is a choice the owner sees.
 */
type Source = 'free' | 'yield' | 'lend' | 'reserve';
type Line = {sym: string; source: Source; amount: string};
type Recipient = {
  to: string;
  lines: Line[];
  /** What to show instead of the raw address — a vault's own name, where it has one. */
  label?: string;
  /** Typed in and not yet in the book: the send writes the entry in the same transaction. */
  needsWhitelist?: boolean;
};

/** Whether this book entry can be paid now, at `to`. */
const payableTo = (b: WhitelistedRecipient, to: string) =>
  b.recipientAddress.toLowerCase() === to.toLowerCase() &&
  (b.status === undefined || b.status === WHITELIST_STATUS.payable || b.status === WHITELIST_STATUS.removalQueued);

const lineKey = (l: {sym: string; source: Source}) => `${l.sym}:${l.source}`;
/**
 * A new line starts at 0, not blank.
 *
 * Empty read as half-drawn next to a filled asset pill and a Max badge. A zero is what the row is
 * actually worth until something is typed, and `lineToRow` already drops a zero from the batch, so
 * showing it changes nothing about what is sent. The field selects on focus, so typing replaces
 * the 0 rather than landing after it.
 */
const newLine = (sym: string, source: Source = 'free'): Line => ({sym, source, amount: '0'});

type Row = {asset: Address; amount: string; withdrawProtocols: Address[]; withdrawAmounts: bigint[]; decimals: number};
/**
 * A coin's free and reserve lines are one balance on chain, so they go out as one transfer: two
 * rows of the same asset with nothing to withdraw are summed into the first.
 */
const mergeFree = (rows: Row[]): Row[] => {
  const out: Row[] = [];
  for (const r of rows) {
    const same = r.withdrawProtocols.length === 0 && out.find((o) => o.asset === r.asset && o.withdrawProtocols.length === 0);
    if (same) same.amount = formatUnits(parseUnits(same.amount, r.decimals) + parseUnits(r.amount, r.decimals), r.decimals);
    else out.push({...r});
  }
  return out;
};
const parse = (v: string, d: number): bigint => {
  try {
    return v && Number(v) > 0 ? parseUnits(v as `${number}`, d) : 0n;
  } catch {
    return 0n;
  }
};


/**
 * The avatar that opens the address book — a mark inside the address field rather than a labelled
 * button beside it. The field is what it acts on, so it belongs in the field; the width it gives
 * back is width the address itself needed.
 *
 * A contact silhouette, not a book: what the control produces is a PERSON to pay, and the avatar is
 * the mark every phone already uses for that. FILLED rather than stroked, because the tile around
 * it is the frame an avatar wants — head and shoulders in solid accent read as a face at 20pt,
 * where two thin outlines inside a small square read as a diagram of one.
 *
 * The head overlaps the shoulder dome by a point, so the two shapes merge into one silhouette
 * instead of a circle floating above an arc.
 */
function AvatarIcon({color}: {color: string}) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Circle cx={12} cy={8} r={4.2} fill={color} />
      <Path d="M20 21a8 8 0 0 0-16 0Z" fill={color} />
    </Svg>
  );
}

/**
 * Send composer: one recipient, with token lines, and a line is a single amount field with the asset
 * pill inside it. One recipient per payment, as the vault's own sends are; several tokens to that
 * recipient go out together.
 *
 * The pill picks the SOURCE as well as the token — "USDC", "USDC (Yielding)", "USDC (Lending)" — the
 * same way the web's asset dropdown surfaces the earning balance as its own entry. A line drawn from a
 * position withdraws exactly that amount from it and sends it; nothing is pulled from a position the
 * user did not choose. Sent as one gasless batch.
 */
/**
 * `anyone`: Payees › Send to anyone — no payee chosen beforehand, so the address is typed (or
 * scanned) here, with "Save to payees", off by default, to add it to the book with the payment.
 */
export function SendScreen({anyone = false}: {anyone?: boolean} = {}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const sheetStyles = useSheetStyles(makeStyles);
  const c = useColors();
  const {height: screenHeight} = useWindowDimensions();
  const unlocked = useWallet((s) => s.unlocked);
  const watching = useWatching(useNetwork((s) => s.network));
  const getSigner = useWallet((s) => s.signer);
  const owner = useWallet((s) => s.address);
  const network = useNetwork((s) => s.network);
  const assets = useAssetCatalog(network);
  const stable = assets.find((a) => a.kind === 'stable');
  const first = assets[0]?.symbol ?? 'USDC';
  const vault = useActiveVaultAddress(network);
  // A daily send allowance of $0 turns plain sends off: the vault then pays only a saved recipient.
  const sendsOff = useAllowancesOff(vault, network).sends;
  // A locked vault pays only the address book, as an allowance of $0 does: the same route, a
  // different reason. Refused for any other cause (send_allowance_off) it is `sendsOff` above.
  const sendGate = useCapability('send');
  const lockedSends = !sendGate.allowed && sendGate.reason !== 'send_allowance_off' && sendGate.reason !== 'watch_only';

  const bal = useVaultBalances(network);
  const weth = useWethFeeCoin(network, vault);
  const feeFloor = useFeeFloor(network);
  const pos = useVaultPositions(vault, network);
  // Tokens pasted in by contract address. A line on one carries the ADDRESS as its `sym` — a pasted
  // token may call itself anything, "USDC" included, so its name never keys or matches anything.
  const custom = useCustomTokens(network, vault);
  /**
   * Lido's stETH, offered as a token to send: its withdrawal is a queue, so the Yielding line cannot
   * pay it out, but the stETH itself can go now. Less the earn fee it owes, which is collected before
   * the send (vault/position-send). It rides the pasted-token path: a line carries its address as
   * its `sym`.
   */
  const [positionTokens, setPositionTokens] = useState<PositionToken[]>([]);
  const [positionTokensRead, setPositionTokensRead] = useState(0);
  useEffect(() => {
    if (!vault) return setPositionTokens([]);
    let live = true;
    fetchPositionTokens(vault, network, pos.positions)
      .then((list) => live && setPositionTokens(list))
      .catch(() => live && setPositionTokens([]));
    return () => {
      live = false;
    };
  }, [vault, network, pos.positions, positionTokensRead]);
  const positionTokenOf = (sym: string) => positionTokens.find((x) => x.address.toLowerCase() === sym.toLowerCase());
  const customOf = (sym: string) =>
    custom.tokens.find((x) => x.address.toLowerCase() === sym.toLowerCase()) ?? positionTokenOf(sym);
  /**
   * A token pasted in by address: drawn as a lettered badge, never a real token's logo. A position's
   * own token (stETH) is a known token, so it keeps its logo.
   */
  const pastedOnly = (sym: string) => custom.tokens.some((x) => x.address.toLowerCase() === sym.toLowerCase());
  /** What a line's token is called on screen. */
  const nameOf = (sym: string) => customOf(sym)?.symbol ?? displaySymbol(sym);
  /**
   * The daily send allowance in whole dollars: what a plain send may move at once.
   *
   * The vault refuses more (`PaymentExceedsRiskCap`) and nothing here said so — a vault holding
   * $11,705 offered a Max of all of it, and the send failed at the signature with a revert nobody
   * could read. Before activation, or when the read fails, it is the contract's ceiling, which no
   * vault's own allowance is above. What was already sent today is taken off it ({sentToday}).
   */
  const [allowance, setAllowance] = useState<number>(Number(RISK_BOUNDS.sendDailyAllowance.max));
  // No limit (vault 1.1.1 on, where a new vault starts): a plain send takes any asset, any amount.
  const [unlimited, setUnlimited] = useState(false);
  // The wait before a saved payee is one, said under "Save to payees".
  const [timelock, setTimelock] = useState<bigint | null>(null);
  // Send to anyone: the vault's own daily limit, said under the address ("$500 per 24 hours", or
  // "$320 left of $500 · resets 14:05" once some of it is used). None until it is read, and none
  // with no limit.
  const [limit, setLimit] = useState<bigint | null>(null);
  // What plain sends have used of it in the vault's current 24 hours, read again on every return
  // to the page so a send just made is counted.
  const [sentToday, setSentToday] = useState<{usd: number; resetsAt: number | null} | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!vault) return setSentToday(null);
      let live = true;
      readSentToday(vault, network).then((r) => live && setSentToday(r));
      return () => {
        live = false;
      };
    }, [vault, network]),
  );
  useEffect(() => {
    if (!vault) return;
    let live = true;
    getRiskConfig(vault, network).then((r) => {
      if (live) setAllowance(Number(r.read ? r.sendDailyAllowance : RISK_BOUNDS.sendDailyAllowance.max));
      if (live) setUnlimited(r.read && r.sendDailyAllowance === NO_LIMIT);
      if (live && r.read) setTimelock(r.timelock);
      if (live) setLimit(r.read && r.sendDailyAllowance !== NO_LIMIT && r.sendDailyAllowance > 0n ? r.sendDailyAllowance : null);
    });
    return () => {
      live = false;
    };
  }, [vault, network]);
  // The address book, for the id a whitelisted payment is made by.
  const [book, setBook] = useState<WhitelistedRecipient[]>([]);
  useEffect(() => {
    // Another network's book is never this one's: a payment is made by the entry's id there.
    setBook([]);
    if (!vault) return;
    let live = true;
    fetchWhitelist(vault, network).then((b) => live && setBook(b));
    return () => {
      live = false;
    };
  }, [vault, network]);

  const [recipient, setRecipient] = useState<Recipient>({to: '', lines: [newLine(first)]});
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  /**
   * A recipient chosen on the pushed page is left in a one-slot store and the page unwinds.
   *
   * Applied and then cleared, so returning to this screen later does not re-apply the last
   * pick over whatever is there now.
   */
  const picked = useRecipientPick((st) => st.picked);
  const clearPicked = useRecipientPick((st) => st.clear);
  useEffect(() => {
    if (!picked) return;
    patchR({to: picked.address, label: picked.label, needsWhitelist: picked.addToBook});
    clearPicked();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);
  // The payee's name as saved on this phone, live: renamed here, it shows at once. A picked label
  // (a vault of one's own) stands in where none is saved.
  const savedName = useRecipientName(network, recipient.to || null);
  const setName = useRecipientNames((st) => st.setName);
  const toName = savedName ?? recipient.label;
  /** Send to anyone, saved as a payee: the name typed for it, null until one is. Kept on this phone, once the payment is signed. */
  const [payeeName, setPayeeName] = useState<string | null>(null);
  /**
   * Where the saved payee may be paid: this network only, or the same address on every EVM network
   * (vault 1.2.1, or an upgrade to it riding in front). Not from Tron, whose addresses are its own.
   */
  const [everyEvm, setEveryEvm] = useState(false);
  const [netPicker, setNetPicker] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    setVersion(null);
    if (!anyone || !vault) return;
    let live = true;
    runningVaultVersion(vault, network).then((v) => live && setVersion(v), () => {});
    return () => {
      live = false;
    };
  }, [anyone, vault, network]);
  const planned = anyone && vault ? plannedVaultUpgrade(vault, network) : null;
  const canEvery = anyone && !isTronNetwork(network) && (versionAtLeast(version, BRIDGE_TO_SINCE) || (!!planned && versionAtLeast(planned, BRIDGE_TO_SINCE)));
  const onEvery = canEvery && everyEvm;
  const keepName = () => {
    if (anyone && recipient.needsWhitelist && payeeName != null) setName(network, recipient.to, payeeName);
    setPayeeName(null);
    setEveryEvm(false);
  };
  /** Name the payee on this phone only: no signature, no fee. Saved empty, the name is cleared. */
  const renameTo = () =>
    Alert.prompt(
      t('mobile.payments.edit_name'),
      displayAddress(network, recipient.to),
      [
        {text: t('common.cancel'), style: 'cancel'},
        {text: t('vault.save'), onPress: (v?: string) => setName(network, recipient.to, v ?? '')},
      ],
      'plain-text',
      toName ?? '',
    );
  const [status, setStatus] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [err, setErr] = useState<string | null>(null);

  const meta = (sym: string): {symbol: string; address: Address; decimals: number; kind: string} | undefined => {
    const x = customOf(sym);
    return x ? {symbol: sym, address: x.address, decimals: x.decimals, kind: 'custom'} : assets.find((a) => a.symbol === sym);
  };
  /**
   * Whether a plain send can carry this token: only an allowed stablecoin can, metered by the daily
   * send allowance. Anything else — ETH, BTC, a stock, a pasted token — the vault pays only to a
   * whitelisted recipient whose timelock has run out.
   */
  const plain = (sym: string) => unlimited || meta(sym)?.kind === 'stable';
  /**
   * The coin's yielding position: one that pays out at once when there is one. Lido's ETH (and Tron
   * Stake's TRX) comes out through a queue and a claim days later, so it cannot be withdrawn and sent
   * in one go; it is offered only as a row that cannot be chosen (see {queued}).
   */
  const stakePos = (sym: string): Position | undefined => {
    const staked = pos.positions.filter((p) => p.kind === 'staked' && p.symbol === sym);
    return staked.find((p) => !isQueuedStake(p.protocolName)) ?? staked[0];
  };
  const lendPos = (sym: string): Position | undefined => pos.positions.find((p) => p.kind === 'supplied' && p.symbol === sym);

  // One source of one asset: what it holds and, for a position, the adapter to withdraw from.
  const sourceOf = (sym: string, source: Source): {balance: string; protocol: Address | null; queued?: boolean} => {
    const x = customOf(sym);
    if (x) return {balance: source === 'free' ? x.balance : '0', protocol: null};
    if (source === 'yield') {
      const p = stakePos(sym);
      return {balance: p?.formatted ?? '0', protocol: p?.protocol ?? null, queued: !!p && isQueuedStake(p.protocolName)};
    }
    if (source === 'lend') {
      const p = lendPos(sym);
      return {balance: p?.formatted ?? '0', protocol: p?.protocol ?? null};
    }
    // The free balance, split: what the reserve sets aside, and the rest. Both are paid from the
    // same balance on chain; the split is only how the card shows it.
    const total = balanceOfSymbol(bal.balances, sym);
    const held = reserveHeld(reserveSize(sym), Number(total));
    const d = meta(sym)?.decimals ?? 18;
    const heldUnits = held > 0 ? parse(held.toFixed(Math.min(d, 6)), d) : 0n;
    const totalUnits = parse(total, d);
    const units = source === 'reserve' ? heldUnits : totalUnits - heldUnits;
    return {balance: formatUnits(units > 0n ? units : 0n, d), protocol: null};
  };
  /** Every coin the send pays out, so the float can sit in a coin it does not touch. */
  const spentSyms = recipient.lines.filter((l) => Number(l.amount) > 0).map((l) => l.sym);
  /**
   * A fee coin the vault holds in a yield or lending position, worth at least a fee: when nothing
   * free can pay, a little of it comes out in the same transaction (vault/fee-from-position), so no
   * reserve need be set aside from the free balance, and none is shown. Lido's is not counted: its
   * withdrawal is a queue.
   */
  const feeInPosition = pos.positions.some((p) => {
    if (isQueuedStake(p.protocolName)) return false;
    const usd = meta(p.symbol)?.kind === 'stable' ? 1 : weth && p.symbol === feeWeth(network) ? weth.usd : 0;
    return Number(p.formatted) * usd >= Math.max(feeFloor, 1);
  });
  /** The reserve this coin carries, in tokens: its size when it is the reserve coin, else 0. */
  const reserveSize = (sym: string): number =>
    feeInPosition
      ? 0
      : resolveFeeReserve({
      network,
      vault: bal.vault,
      heldStables: [
        ...assets
          .filter((a) => a.kind === 'stable')
          .map((a) => ({symbol: a.symbol, amount: Number(balanceOfSymbol(bal.balances, a.symbol))})),
        ...(weth ? [{symbol: feeWeth(network), amount: Number(balanceOfSymbol(bal.balances, feeWeth(network)) || 0), usd: weth.usd}] : []),
      ],
      spendSymbol: sym,
      spending: spentSyms,
      floorUsd: feeFloor,
    }).keep;
  const sourceLabel = (source: Source) =>
    source === 'yield'
      ? t('vault.yielding')
      : source === 'lend'
        ? t('vault.lending')
        : source === 'reserve'
          ? t('mobile.payments.source_reserve')
          : t('mobile.payments.from_vault');

  // A balance under a cent (0.000074 USDT, ETH dust a withdrawal left) gets no line and no row.
  const prices = usePrices(network, 0, useMemo(() => assets.map((a) => a.symbol), [assets]));
  const worth = (o: {asset: {symbol: string; kind: string}; balance: string}) =>
    worthShowing(Number(o.balance), o.asset.symbol, prices, o.asset.kind === 'stable');

  // Every asset/source the vault can actually pay from — the picker's rows.
  /** `queued`: a position that withdraws through a queue and a claim, shown in the picker but not choosable. */
  type SourceOption = {
    asset: {symbol: string; address: Address; decimals: number; kind: string};
    source: Source;
    balance: string;
    protocol: Address | null;
    queued?: boolean;
    /** A position's token whose earn fee cannot be collected yet: listed, not choosable. */
    blocked?: boolean;
  };
  const sourceOptions = useMemo<SourceOption[]>(
    () =>
      assets.flatMap((a): SourceOption[] =>
        (['free', 'reserve', 'yield', 'lend'] as Source[])
          .map((source) => ({asset: a, source, ...sourceOf(a.symbol, source)}))
          .filter((o) => o.source === 'free' || worth(o))
          // Lido's queued ETH: not listed once its stETH is offered below, which is the same holding
          // and can be sent now. Without that row (its read failed), the queued row still shows.
          .filter((o) => !(o.queued && positionTokens.length > 0)),
      ).concat(
        custom.tokens.map((x) => ({
          asset: {symbol: x.address, address: x.address, decimals: x.decimals, kind: 'custom'},
          source: 'free',
          balance: x.balance,
          protocol: null,
        })),
        positionTokens.map((x) => ({
          asset: {symbol: x.address, address: x.address, decimals: x.decimals, kind: 'custom'},
          source: 'free' as Source,
          balance: x.balance,
          protocol: null,
          blocked: x.blocked,
        })),
      ),
    [assets, bal.balances, pos.positions, custom.tokens, positionTokens, prices],
  );

  // What the recipient starts with: USDT where the chain has it, with every funded source of it (or a
  // blank line when there is none). Elsewhere EVERY funded source of one token — a stablecoin the vault holds,
  // since that is what people send — so a vault with free, yielding and supplied USDC opens with all
  // three lines ready and nothing to add by hand. Falls back to any funded token, then to a blank
  // line on the first asset.
  const defaultLines = useMemo<Line[]>(() => {
    // USDT first, on every chain that has it, even with none in the vault: it is what people send.
    const usdt = assets.find((a) => a.symbol === 'USDT');
    const funded = sourceOptions.filter((o) => worth(o) && !o.queued);
    if (usdt) {
      const lines = funded.filter((o) => o.asset.symbol === 'USDT').map((o) => newLine(o.asset.symbol, o.source));
      return lines.length ? lines : [newLine('USDT')];
    }
    const pick = funded.find((o) => o.asset.kind === 'stable') ?? funded[0];
    if (!pick) return [newLine(first)];
    return funded.filter((o) => o.asset.symbol === pick.asset.symbol).map((o) => newLine(o.asset.symbol, o.source));
  }, [sourceOptions, first, assets]);

  // Until the user edits the token lines, the recipient tracks that set.
  //
  // It has to be a flag rather than "does this still look like the blank line": balances arrive
  // before positions, so the first pass sets [USDC], and a guard comparing against the original blank
  // line would then refuse the second pass — which is why the yielding line never appeared.
  const [linesTouched, setLinesTouched] = useState(false);
  useEffect(() => {
    if (linesTouched) return;
    setRecipient((r) => ({...r, lines: defaultLines}));
  }, [defaultLines, linesTouched]);

  const patchR = (patch: Partial<Recipient>) => setRecipient((r) => ({...r, ...patch}));
  // Send to anyone: the typed address, and the recipient it makes once it parses (none until then).
  const [draft, setDraft] = useState('');
  const [addrFocused, setAddrFocused] = useState(false);
  const [scanning, setScanning] = useState(false);
  const addGate = useCapability('addWhitelistedRecipient');
  const typeAddress = (v: string) => {
    setDraft(v);
    patchR({to: parseAddress(network, v) ?? '', label: undefined});
  };

  // One transfer per funded line, plus one withdrawal for each distinct position the payment draws
  // on, so funding a line from Earn moves the fee line with it.
  const feeGas = useMemo(() => {
    const funded = recipient.lines.filter((l) => Number(l.amount) > 0);
    const unwinds = new Set(funded.filter((l) => l.source !== 'free').map(lineKey));
    return relayGasFor({transfer: funded.length, withdraw: unwinds.size});
  }, [recipient]);

  const patchLine = (k: number, patch: Partial<Line>) => {
    setLinesTouched(true);
    patchR({lines: recipient.lines.map((l, j) => (j === k ? {...l, ...patch} : l))});
  };
  /** One line's ceiling: what its own source still holds. */
  const maxFor = (l: Line): string => formatUnits(remaining(l.sym, l.source), meta(l.sym)?.decimals ?? 18);

  /**
   * Source picker — every place the vault can pay from as its own entry, "USDC", "USDC Yielding",
   * "USDC Lending", one flat list across all assets.
   *
   * A position is a token in its own right here rather than a mode of one: it has its own balance,
   * its own row on the card and its own amount, and choosing it is the same act as choosing a
   * different coin. `k` is the line being changed, or null when the row is being added.
   */
  const [picker, setPicker] = useState<{k: number | null} | null>(null);
  /**
   * What the wallet holds on the other networks. Picked, the page moves to that network and the card
   * starts again with it: one send is on one network, so they are offered only while nothing else on
   * the card has an amount. To a payee, only from networks whose own book can pay that address — it
   * may be nobody's on the others.
   */
  const showsAll = useShowsAll();
  const all = useAllHoldings(showsAll);
  const [bookNets, setBookNets] = useState<{to: string; on: Network[]}>({to: '', on: []});
  const payeeTo = anyone ? '' : recipient.to;
  const others = all.accounts.filter((a) => a.network !== network);
  const othersKey = others.map((a) => `${a.network}:${a.address}`).join(',');
  useEffect(() => {
    if (!showsAll || !payeeTo) return;
    let live = true;
    Promise.all(
      others.map((a) =>
        fetchWhitelist(a.address, a.network).then(
          (b) => (b.some((x) => payableTo(x, payeeTo)) ? [a.network] : []),
          () => [],
        ),
      ),
    ).then((r) => live && setBookNets({to: payeeTo, on: r.flat()}));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showsAll, payeeTo, othersKey]);
  const elsewhereFor = (k: number | null) =>
    !showsAll || recipient.lines.some((l, j) => j !== k && Number(l.amount) > 0)
      ? []
      : all.rows.filter(
          (r) =>
            r.network !== network &&
            !r.viewOnly &&
            (anyone || !payeeTo || (bookNets.to === payeeTo && bookNets.on.includes(r.network))) &&
            worthShowing(r.free ?? 0, r.symbol, new Map(r.price != null ? [[r.symbol, r.price]] : []), r.stable),
        );
  const chooseOn = (on: Network, sym: string) => {
    actOn(on);
    setLinesTouched(true);
    patchR({lines: [newLine(sym)]});
    setPicker(null);
  };
  const fundRows = useMemo(() => sourceOptions.filter(worth), [sourceOptions, prices]);

  // The fee for sending what the card holds: one transfer per line, one withdrawal per position,
  // counted whether or not a line has an amount yet — so filling one with Max does not move the
  // figure Max was taken against. The live quote with half again on top for gas moving before it
  // lands, whole cents up, at least one cent — what the fee coin keeps back (see {remaining}).
  // Priced for every source the vault holds, doubled, it left dollars behind on a one-coin send.
  const cardGas = useMemo(() => {
    const unwinds = new Set(recipient.lines.filter((l) => l.source !== 'free' && l.source !== 'reserve').map(lineKey));
    return relayGasFor({transfer: Math.max(1, recipient.lines.length), withdraw: unwinds.size});
  }, [recipient.lines]);
  const [feeKeep, setFeeKeep] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    setFeeKeep(null);
    quoteRelayFeeUsd(network, cardGas).then((usd) => {
      if (live && usd != null) setFeeKeep(Math.max(0.01, Math.ceil(usd * 1.5 * 100) / 100));
    });
    return () => {
      live = false;
    };
  }, [network, cardGas]);
  /** What the recipient has not taken yet, plus whatever the row being changed already shows. */
  const pickableFor = (k: number | null) =>
    fundRows.filter((o) => {
      const key = `${o.asset.symbol}:${o.source}`;
      return !recipient.lines.some((l, j) => j !== k && lineKey(l) === key);
    });
  const choose = (k: number | null, sym: string, source: Source) => {
    setLinesTouched(true);
    const lines = recipient.lines;
    patchR({lines: k == null ? [...lines, newLine(sym, source)] : lines.map((l, j) => (j === k ? newLine(sym, source) : l))});
    setPicker(null);
  };


  // Line → {amount, withdrawProtocols, withdrawAmounts}. A position source withdraws exactly what it
  // sends; the free balance withdraws nothing. Null if it sends nothing.
  const lineToRow = (l: Line) => {
    const m = meta(l.sym);
    if (!m) return null;
    const total = parse(l.amount, m.decimals);
    if (total === 0n) return null;
    const {protocol} = sourceOf(l.sym, l.source);
    return {
      asset: m.address as Address,
      amount: formatUnits(total, m.decimals),
      withdrawProtocols: protocol ? [protocol] : [],
      withdrawAmounts: protocol ? [total] : [],
      decimals: m.decimals,
    };
  };

  const rows = useMemo(
    () =>
      isPayableAddress(recipient.to, network)
        ? mergeFree(recipient.lines.map(lineToRow).filter((x): x is NonNullable<typeof x> => x != null))
        : [],
    [recipient, network, pos.positions],
  );
  /**
   * What ONE line may still draw: its source's balance. The recipient never holds two lines of one
   * source, so no other line claims from it. Counted in base units, not floats, so Max on an
   * 18-decimal token is exact rather than a rounded value that overshoots by a wei.
   *
   * The fee coin keeps back what this very send will be billed: the relayer charges AFTER the
   * transfers, so a batch that sends every last unit of the coin it is billed in reverts at the
   * charge with `fee-leg-failed`. That fee is priced for the card as it stands — every line on it,
   * each position unwound — at half again the live quote, so a gas rise before it lands cannot
   * outgrow it; adding a line re-prices it. It comes out of the reserve line first and
   * the free line after; while the quote is out (or failed), the whole reserve is held.
   */
  const remaining = (sym: string, source: Source): bigint => {
    const d = meta(sym)?.decimals ?? 18;
    const own = parse(sourceOf(sym, source).balance, d);
    if (sym !== stable?.symbol || (source !== 'free' && source !== 'reserve')) return own;
    const held = parse(sourceOf(sym, 'reserve').balance, d);
    const fee = feeKeep == null ? held : parse(feeKeep.toFixed(Math.min(d, 6)), d);
    const left = source === 'reserve' ? own - fee : own - (fee > held ? fee - held : 0n);
    return left > 0n ? left : 0n;
  };
  const anyOver = recipient.lines.some((l) => exceedsMax(l.amount, maxFor(l)));
  // The funded lines a plain send would refuse, by name. Any one of them sends the whole card as a
  // whitelisted payment — stablecoins too, which a whitelisted recipient can be paid in as well.
  const bookOnly = Array.from(new Set(recipient.lines.filter((l) => Number(l.amount) > 0 && !plain(l.sym)).map((l) => nameOf(l.sym))));
  const entry = recipient.to
    ? book.find(
        (b) => payableTo(b, recipient.to),
      )
    : undefined;
  // A plain send carries only stablecoins, each counted at a dollar, as the vault meters them.
  const plainTotal = recipient.lines.reduce((n, l) => n + (plain(l.sym) ? Number(l.amount) || 0 : 0), 0);
  // What is left of the allowance today, cents down: the vault refuses a send over it.
  const used = sentToday?.resetsAt && sentToday.resetsAt > Date.now() / 1000 ? sentToday.usd : 0;
  const left = Math.max(0, Math.floor((allowance - used) * 100) / 100);
  const leftText = `$${left.toLocaleString(undefined, {maximumFractionDigits: 2})}`;
  const limitText =
    limit == null
      ? null
      : used > 0
        ? t('mobile.payments.max_send_left', {
            left: leftText,
            value: fmtAllowance(limit, t),
            time: new Date(sentToday!.resetsAt! * 1000).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
          })
        : t('mobile.payments.max_send_daily', {value: fmtAllowance(limit, t)});
  const overPlain = !unlimited && allowance > 0 && plainTotal > left;
  // With plain sends off, every funded card goes as a whitelisted payment — and so does one over the
  // allowance to a saved recipient that is payable, since the address book is not metered by it.
  const viaBook =
    bookOnly.length > 0 || ((sendsOff || lockedSends) && recipient.lines.some((l) => Number(l.amount) > 0)) || (overPlain && !!entry);
  const bookBlocked = viaBook && !!recipient.to && !entry;
  const overAllowance = overPlain && !viaBook;
  const canSubmit = !watching && unlocked && !!stable && status !== 'busy' && rows.length > 0 && !anyOver && !bookBlocked && !overAllowance;

  const onSubmit = async () => {
    if (!vault || !stable) return;
    setStatus('busy');
    setErr(null);
    /**
     * Bill the coin the fee float sits in when no line spends it — see {feeCoinForSpend}. Each line
     * holds the float back only in its own coin, so a card paying out all of the owner's first fee
     * coin (while the float sits in, say, WETH) left nothing for the charge the relayer was hinted.
     */
    const floatCoin = resolveFeeReserve({
      network,
      vault: bal.vault,
      heldStables: [
        ...assets
          .filter((a) => a.kind === 'stable')
          .map((a) => ({symbol: a.symbol, amount: Number(balanceOfSymbol(bal.balances, a.symbol))})),
        ...(weth ? [{symbol: feeWeth(network), amount: Number(balanceOfSymbol(bal.balances, feeWeth(network)) || 0), usd: weth.usd}] : []),
      ],
      spending: spentSyms,
      floorUsd: feeFloor,
    }).coin;
    const spent = spentSyms.map((s) => s.toUpperCase());
    const pinned = floatCoin && !spent.includes(floatCoin.toUpperCase()) ? feeCoinForSpend(network, floatCoin, '') : null;
    const billCoin = pinned ?? stable.address;
    const pinFee = !!pinned;
    const tx = showTx(
      rows.length === 1
        ? // `fmtShort`, as the lists use: `fmtNum` keeps up to seven decimals under 1, which is right
          // for a balance and too long for a line reporting what was just sent.
          `${t('vault.send')} ${fmtShort(Number(rows[0].amount))} ${nameOf(assets.find((a) => a.address === rows[0].asset)?.symbol ?? rows[0].asset)}`
        : t('mobile.payments.send_n_payments', {count: rows.length}),
      network,
    );
    try {
      const acct = await getSigner();
      // stETH's earn fee first, by Bitty's relayer, and landed before the send is signed: sent out
      // of the vault without it, the fee on what the stake earned would never be charged.
      for (const l of recipient.lines) {
        const p = Number(l.amount) > 0 ? positionTokenOf(l.sym) : undefined;
        if (p) await collectFeeFirst(network, vault, p);
      }
      const h =
        viaBook && entry
          ? await sendToWhitelisted({account: acct, vault, network, id: entry.id, rows, stableCoin: billCoin, pinFee})
          : await sendWithWhitelist({
              account: acct,
              vault,
              network,
              recipient: recipient.to as Address,
              rows,
              addToWhitelist: !!recipient.needsWhitelist,
              everyEvm: onEvery,
              stableCoin: billCoin,
              pinFee,
            });
      tx.success(h);
      // Saved as a payee with the payment: the Overview's "no payees" dot can go now.
      if (recipient.needsWhitelist && vault) usePayeeAdding.getState().mark(vault);
      keepName();
      setStatus('done');
      // The payee stays: it was chosen before this page, which has no picker of its own now.
      setRecipient((r) => ({...r, needsWhitelist: false, lines: defaultLines}));
      setLinesTouched(false);
      custom.reload();
      setPositionTokensRead((n) => n + 1);
      // Sent: back to where Send was opened from, as the wallet's Send does; the toast follows.
      if (nav.canGoBack()) nav.goBack();
    } catch (e) {
      if (e instanceof FeeCollectionFailed) {
        // Nothing was signed or sent. The figures may be stale (a fee collected by someone else).
        tx.error(e.message);
        setPositionTokensRead((n) => n + 1);
        setErr(t('mobile.payments.fee_collect_failed'));
        setStatus('error');
        return;
      }
      const msg = String((e as Error)?.message ?? e);
      tx.error(msg);
      // Signed for a multisig and waiting for the other owners: not an error on this page either.
      if (softMessage(msg)) {
        keepName();
        setStatus('done');
        if (nav.canGoBack()) nav.goBack();
        return;
      }
      setErr(msg);
      setStatus('error');
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      {/* The scroll view is the whole page, so a drag anywhere scrolls; the button holds the bottom. */}
      <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {/* Grouped like Settings: who, then what, then a way to add more. */}
        {anyone ? (
          <>
          <SettingsGroup>
            {/* Send to anyone: the address typed here, and whether to keep it as a payee. */}
            <View style={styles.addrRow}>
              {/* A whole address runs past the row: shown short (0x1234ab…cdef12) unless being
                  edited, so the clear and scan buttons stay in view. */}
              <TextInput
                style={[styles.addrInput, draft.length > 0 && !parseAddress(network, draft) && styles.addrErr]}
                placeholder={t('mobile.vault.enter_address')}
                placeholderTextColor={c.subtext}
                autoCapitalize="none"
                autoCorrect={false}
                autoFocus
                numberOfLines={1}
                value={!addrFocused && parseAddress(network, draft) ? shortAddress(draft) : draft}
                onFocus={() => setAddrFocused(true)}
                onBlur={() => setAddrFocused(false)}
                onChangeText={typeAddress}
              />
              {/* Typed (or scanned) wrong: cleared in one tap, as the amounts are. */}
              {draft.length > 0 ? (
                <View style={styles.addrClear}>
                  <ClearBtn onPress={() => typeAddress('')} />
                </View>
              ) : null}
              <ScanButton onPress={() => setScanning(true)} />
            </View>
            <View style={styles.saveRow}>
              <View style={styles.toLine}>
                <Text style={styles.saveLabel}>{t('mobile.payments.save_to_payees')}</Text>
                {/* With no timelock a payee is payable at once: nothing to say. */}
                {timelock != null && timelock !== 0n ? (
                  <Text style={styles.toAddrMuted}>{`${t('mobile.payments.whitelist_wait')} ${fmtWait(timelock, t)}`}</Text>
                ) : null}
              </View>
              <Switch value={!!recipient.needsWhitelist && addGate.allowed} disabled={!addGate.allowed} onValueChange={(v) => patchR({needsWhitelist: v})} />
            </View>
            {/* As on New payee: a name for it on this phone, if wanted. One it has already is there to change. */}
            {recipient.needsWhitelist && addGate.allowed ? (
              <TextInput
                style={styles.nameInput}
                placeholder={`${t('mobile.payments.recipient_name')} · ${t('mobile.payments.name_local_only')}`}
                placeholderTextColor={c.subtext}
                accessibilityLabel={t('mobile.payments.recipient_name')}
                autoCapitalize="words"
                autoCorrect={false}
                returnKeyType="done"
                value={payeeName ?? savedName ?? ''}
                onChangeText={setPayeeName}
              />
            ) : null}
            {recipient.needsWhitelist && addGate.allowed && canEvery ? (
              <Pressable style={({pressed}) => [styles.netRow, pressed && styles.pressed]} onPress={() => (Keyboard.dismiss(), setNetPicker(true))} accessibilityRole="button">
                <Text style={[styles.saveLabel, styles.netLabel]}>{t('mobile.payments.payee_network')}</Text>
                <Text style={styles.netValue} numberOfLines={1}>
                  {onEvery ? t('mobile.payments.chain_all_evm') : networkLabel(network, t)}
                </Text>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                  <Path d="M9 6l6 6-6 6" stroke={c.subtext} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </Pressable>
            ) : null}
          </SettingsGroup>
          {recipient.needsWhitelist && addGate.allowed && onEvery ? <Text style={styles.anyoneLimit}>{t('mobile.payments.chain_all_evm_note')}</Text> : null}
          {/* The limit a send to anyone is held to, here rather than under the Payees button. */}
          {limitText ? <Text style={styles.anyoneLimit}>{limitText}</Text> : null}
          </>
        ) : (
        <SettingsGroup>
            {/* Chosen, not typed. The common case on this screen is paying somewhere the vault
                has paid before, or one of the owner's own vaults, and both are lists the app
                already holds; typing an address is the exception and lives inside the picker.
                */}
              {/* The payee was chosen on Payees before this page opened, so it is shown, not picked
                  again. Only with none (nothing chosen) does the row still open the picker. */}
              <Pressable
                style={({pressed}) => [styles.toField, pressed && !recipient.to && styles.pressed]}
                disabled={!!recipient.to}
                onPress={() => nav.navigate('SelectRecipient')}
                accessibilityRole="button"
                accessibilityLabel={t('mobile.payments.select_recipient')}>
                {/* The mark alone, no disc. It was a tinted tile when it was a BUTTON inside a
                    text field and had to look tappable; the whole row is the button now, so the
                    disc was a second target drawn around nothing. */}
                <AvatarIcon color={c.accent} />
                {/* Name AND address: the name is what the user recognises and the address is what
                    actually gets paid, so neither can be the only thing shown. The address is
                    shown in full, wrapping if it must — the bar grows rather than cut it, since
                    a shortened address is one a look-alike can pass for. */}
                {recipient.to ? (
                  <View style={styles.toLine}>
                    {/* The name, or "Add name" where none is saved, with the pencil: a tap renames
                        the payee on this phone. */}
                    <Pressable
                      onPress={renameTo}
                      hitSlop={6}
                      style={({pressed}) => [styles.toNameRow, pressed && styles.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={t('mobile.payments.edit_name')}>
                      <Text style={toName ? styles.toValue : styles.toNameAdd} numberOfLines={1}>
                        {toName ?? t('mobile.payments.edit_name')}
                      </Text>
                      <Svg width={13} height={13} viewBox="0 0 24 24">
                        <Path
                          d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"
                          stroke={toName ? c.subtext : c.accent}
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          fill="none"
                        />
                      </Svg>
                    </Pressable>
                    <Text style={styles.toAddrMuted}>{displayAddress(network, recipient.to)}</Text>
                  </View>
                ) : (
                  <Text style={styles.toPlaceholder} numberOfLines={1}>
                    {t('mobile.payments.select_recipient')}
                  </Text>
                )}
                {recipient.to ? null : <Text style={styles.chev}>›</Text>}
              </Pressable>
        </SettingsGroup>
        )}
        <SettingsGroup>
            {recipient.lines.map((l, k) => {
              const max = maxFor(l);
              const over = exceedsMax(l.amount, max);
              const sym = nameOf(l.sym);
              const hasAmount = Number(l.amount) > 0;
              return (
                <View key={k} style={[styles.line, k < recipient.lines.length - 1 && styles.lineDivider]}>
                  {/* Asset first, amount after it, as on the web: the row reads "what, then how
                      much". The pill picks the token AND the source it comes out of. At the end,
                      exactly one control — what this source still holds with a Max badge while the
                      field is empty, and a clear once something is typed.
                      
                      There is no delete. A row with nothing in its amount is not part of the
                      payment: `lineToRow` returns null for a zero, so the batch is built from the
                      funded rows alone. Clearing the amount IS removing the row, which leaves one
                      control at the end of the bar instead of two that both look like they undo
                      something. */}
                  <View style={styles.field}>
                    <Pressable style={styles.assetPill} onPress={() => setPicker({k})}>
                      <TokenIcon symbol={nameOf(l.sym)} size={20} badgeOnly={pastedOnly(l.sym)} network={network} />
                      <Text style={styles.assetSym}>{sym}</Text>
                      {l.source !== 'free' ? <Text style={styles.assetSource}>{sourceLabel(l.source)}</Text> : null}
                    </Pressable>
                    <TextInput
                      style={[styles.fieldInput, over && styles.inputOver]}
                      keyboardType="decimal-pad"
                      value={l.amount}
                      selectTextOnFocus
                      onChangeText={(v) => patchLine(k, {amount: v})}
                    />
                    {hasAmount ? (
                      <ClearBtn onPress={() => patchLine(k, {amount: '0'})} />
                    ) : worthShowing(Number(max), nameOf(l.sym), prices, meta(l.sym)?.kind === 'stable') ? (
                      <Pressable style={styles.maxBtn} onPress={() => patchLine(k, {amount: max})} hitSlop={8}>
                        <Text style={styles.balInline} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{fmtNum(Number(max))}</Text>
                        {/* `common.max` and NOT `vault.max`: the latter is the literal "Max" in
                            every locale that has it and missing from seven of them, so the badge
                            was English at best. This is the same key the Trade screen's Max pill
                            uses, and it is translated everywhere. */}
                        <Text style={styles.maxBadge}>{t('common.max')}</Text>
                      </Pressable>
                    ) : null}
                  </View>

                  {over ? <Text style={styles.over}>{t('vault.exceeds_balance')}</Text> : null}
                  {hasAmount && Number(positionTokenOf(l.sym)?.fee ?? 0) > 0 ? (
                    <Text style={styles.hint}>
                      {t('mobile.payments.position_token_fee', {fee: fmtShort(Number(positionTokenOf(l.sym)!.fee)), token: sym})}
                    </Text>
                  ) : null}
                </View>
              );
            })}
        </SettingsGroup>

            {/* The one network this goes out on, in words: it follows the asset picked. */}
            <Text style={styles.anyoneLimit}>{`${t('mobile.settings.network')}: ${networkLabel(network, t)}`}</Text>

            {/* Always offered. With every listed token already on the card the sheet still holds
                the field for a token pasted by contract address, which is the only way to send one
                the vault's list does not show — hiding the row once the last listed token was
                added left that unreachable. */}
            <SettingsGroup>
              <Pressable style={({pressed}) => [styles.addRow, pressed && styles.pressed]} onPress={() => setPicker({k: null})}>
                <Text style={styles.addToken}>＋ {t('mobile.payments.add_token')}</Text>
              </Pressable>
            </SettingsGroup>

        {lockedSends ? (
          <Text style={bookBlocked ? styles.err : styles.hint}>{t('mobile.vault.lock_send_book_only')}</Text>
        ) : sendsOff ? null : overAllowance ? (
          <Text style={styles.err}>
            {used > 0
              ? t('mobile.payments.over_send_left', {left: leftText, value: `$${allowance.toLocaleString()}`})
              : t('mobile.payments.over_send_allowance', {value: `$${allowance.toLocaleString()}`})}
          </Text>
        ) : bookOnly.length > 0 && bookBlocked ? (
          // Only when it stops the send: to a payee whose wait is over it would say nothing new.
          <Text style={styles.err}>{t('mobile.payments.whitelisted_only', {tokens: bookOnly.join(', ')})}</Text>
        ) : null}
        {status === 'error' && err ? <Text style={styles.err}>{err}</Text> : null}
      </ScrollView>

      <View style={styles.footer}>
      <ConfirmButton onPress={onSubmit} disabled={!canSubmit} gas={feeGas} locked={lockedSends && bookBlocked} />
      </View>
      {/* One flat list of every place the vault can pay from. Tapping an entry picks it and
          closes — a row carries one source, and its amount is set on the card. */}
      <Sheet
        visible={picker != null}
        title={t('vault.select_asset')}
        onClose={() => setPicker(null)}
        height={Math.round(screenHeight * 0.618)}>
        <ScrollView showsVerticalScrollIndicator={false}>
          <SheetCard rows>
          {picker == null
            ? null
            : pickableFor(picker.k).map((o) => {
                const sym = nameOf(o.asset.symbol);
                const pasted = customOf(o.asset.symbol);
                const key = `${o.asset.symbol}:${o.source}`;
                const line = picker.k == null ? null : recipient.lines[picker.k];
                const on = line != null && lineKey(line) === key;
                // Send to anyone: what a plain send cannot carry (a coin that is not a stablecoin, while the
                // vault has limits) goes to a payee only, and a position's own token (stETH) always does —
                // listed, with why, not choosable.
                const payeeOnly = anyone && (!plain(o.asset.symbol) || !!positionTokenOf(o.asset.symbol));
                return (
                  <Pressable
                    key={key}
                    style={[sheetStyles.pickRow, (o.queued || o.blocked || payeeOnly) && sheetStyles.pickRowOff]}
                    disabled={o.queued || o.blocked || payeeOnly}
                    onPress={() => choose(picker.k, o.asset.symbol, o.source)}>
                    <TokenIcon symbol={sym} size={30} badgeOnly={pastedOnly(o.asset.symbol)} network={network} />
                    <View style={sheetStyles.pickCol}>
                      <Text style={sheetStyles.pickLabel}>{o.source === 'free' ? sym : `${sym} ${sourceLabel(o.source)}`}</Text>
                      {/* A pasted token is known by its address, not its name: shown in full. */}
                      {pasted && !positionTokenOf(o.asset.symbol) ? <Text style={sheetStyles.pickAddr}>{asShown(pasted.address)}</Text> : null}
                      {/* stETH: what goes to Bitty before the send, or why it cannot go yet. */}
                      {payeeOnly ? (
                        <Text style={sheetStyles.pickNote}>{t('mobile.payments.position_token_payee_only', {token: sym})}</Text>
                      ) : o.blocked ? (
                        <Text style={sheetStyles.pickNote}>{t('mobile.payments.position_token_blocked')}</Text>
                      ) : Number(positionTokenOf(o.asset.symbol)?.fee ?? 0) > 0 ? (
                        <Text style={sheetStyles.pickNote}>
                          {t('mobile.payments.position_token_fee', {fee: fmtShort(Number(positionTokenOf(o.asset.symbol)!.fee)), token: sym})}
                        </Text>
                      ) : null}
                      {/* Lido's ETH: shown so the vault's holding is not missing, but it pays out only after a claim. */}
                      {o.queued ? <Text style={sheetStyles.pickNote}>{t('mobile.payments.source_needs_claim')}</Text> : null}
                    </View>
                    <Text style={sheetStyles.pickSub}>
                      {(o.source === 'free' || o.source === 'reserve') && balanceReadFailed(bal.balances, o.asset.symbol)
                        ? '—'
                        : o.queued
                        ? fmtNum(Number(o.balance))
                        : fmtNum(Number(formatUnits(remaining(o.asset.symbol, o.source), o.asset.decimals)))}
                    </Text>
                    {on ? (
                      <Svg width={18} height={18} viewBox="0 0 24 24">
                        <Path d="M20 6 9 17l-5-5" stroke={c.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                      </Svg>
                    ) : null}
                  </Pressable>
                );
              })}
          {(picker == null ? [] : elsewhereFor(picker.k)).map((r) => (
            <Pressable key={`${r.network}:${r.address}`} style={sheetStyles.pickRow} onPress={() => chooseOn(r.network, r.symbol)}>
              <TokenIcon symbol={r.symbol} uri={r.icon} size={30} network={r.network} />
              <View style={sheetStyles.pickCol}>
                <Text style={sheetStyles.pickLabel}>{displaySymbol(r.symbol)}</Text>
                <Text style={sheetStyles.pickNote}>{networkLabel(r.network, t)}</Text>
              </View>
              <Text style={sheetStyles.pickSub}>{fmtNum(r.free ?? 0)}</Text>
            </Pressable>
          ))}
          <AddByAddress
            onAdd={async (address) => {
              const x = await custom.add(address);
              if (!picker) return;
              // Already on the card: nothing to add, just close.
              const taken = recipient.lines.some((l, j) => j !== picker.k && lineKey(l) === `${x.address}:free`);
              if (taken) setPicker(null);
              else choose(picker.k, x.address, 'free');
            }}
          />
          </SheetCard>
        </ScrollView>
      </Sheet>
      {anyone ? (
        <QrScanner
          visible={scanning}
          onScan={(a) => {
            setScanning(false);
            typeAddress(displayAddress(network, a));
          }}
          onClose={() => setScanning(false)}
        />
      ) : null}
      {canEvery ? (
        <PickerSheet
          visible={netPicker}
          title={t('mobile.payments.payee_network')}
          items={[
            {key: 'here', label: networkLabel(network, t), sub: t('mobile.payments.chain_here_sub'), icon: <NetworkIcon network={network} size={30} />},
            {key: 'evm', label: t('mobile.payments.chain_all_evm'), icon: <AllNetsIcon color={c.subtext} bg={c.neutralSoft} />},
          ]}
          selected={onEvery ? 'evm' : 'here'}
          onSelect={(k) => {
            setEveryEvm(k === 'evm');
            setNetPicker(false);
          }}
          onClose={() => setNetPicker(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  container: {flex: 1, backgroundColor: c.bg},
  scroll: {flex: 1},
  body: {flexGrow: 1, padding: 16, gap: 24, paddingBottom: 16},
  footer: {paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16},
  // The whole bar is the button: the mark, the chosen recipient, and a chevron.
  addrRow: {flexDirection: 'row', alignItems: 'stretch', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border},
  addrInput: {flex: 1, minWidth: 0, minHeight: 56, color: c.text, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15},
  addrErr: {color: c.danger},
  addrClear: {justifyContent: 'center', paddingLeft: 4, paddingRight: 8},
  nameInput: {minHeight: 52, color: c.text, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
  saveRow: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, paddingHorizontal: 16},
  saveLabel: {color: c.text, fontSize: 15, fontWeight: '600'},
  toField: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, paddingHorizontal: 16},
  pressed: {opacity: 0.6},
  // Two lines where a vault has a name, one where the address is all there is.
  toLine: {flex: 1, gap: 2, minWidth: 0},
  // The name yields first; the address is the part that must stay whole.
  toValue: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
  toNameRow: {flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', maxWidth: '100%'},
  toNameAdd: {color: c.accent, fontSize: 14, fontWeight: '600', flexShrink: 1},
  toAddr: {color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
  toAddrMuted: {color: c.subtext, fontSize: 13, fontVariant: ['tabular-nums']},
  netRow: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
  netLabel: {flex: 1},
  netValue: {color: c.subtext, fontSize: 14, flexShrink: 1},
  anyoneLimit: {color: c.subtext, fontSize: 13, marginTop: -8, paddingHorizontal: 16},
  toPlaceholder: {color: c.subtext, fontSize: 15, flex: 1},
  chev: {color: c.subtext, fontSize: 20, fontWeight: '300'},
  inputErr: {borderWidth: 1, borderColor: c.danger},
  /**
   * Borderless and only as wide as the glyph: it is one mark at the end of the row, not a second
   * field beside the address.
   *
   * 26 rather than 36, because the width it took came straight out of the field next to it — the
   * address is 42 characters of monospace and the amount shares its bar with a pill and a Max
   * badge, so both were paying for whitespace around an 18pt icon. The TOUCH target is unchanged:
   * hitSlop on each control carries it back past 44, which is what the finger actually hits.
   * Full field height, so the mark centres on the field rather than floating beside it.
   */
  // One row per token in the group, a hairline between, as a Settings group draws its rows.
  line: {gap: 4, paddingHorizontal: 16, paddingVertical: 8},
  lineDivider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border},
  field: {flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8},
  // minWidth 0 so a long balance beside it cannot push the input past the field's edge.
  fieldInput: {flex: 1, minWidth: 0, color: c.text, fontSize: 17, paddingVertical: 0},
  // Balance and badge are one target: tapping either fills the field, as on the web.
  maxBtn: {flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: 124},
  balInline: {color: c.subtext, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'], flexShrink: 1},
  maxBadge: {color: c.accent, backgroundColor: c.accentSoft, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2, overflow: 'hidden'},
  assetPill: {flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.neutralSoft, borderRadius: 18, paddingVertical: 7, paddingHorizontal: 10},
  assetSym: {color: c.text, fontSize: 14, fontWeight: '700'},
  assetSource: {color: c.subtext, fontSize: 11, fontWeight: '600'},
  over: {color: c.danger, fontSize: 12, paddingBottom: 4},
  inputOver: {color: c.danger},
  hint: {color: c.subtext, fontSize: 12},
  // The chooser's rows: FundRow's head metrics, so switching from the list to the sources does
  // not shift anything sideways or vertically.
  pickRow: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
  pickCol: {flex: 1},
  pickLabel: {color: c.text, fontSize: 15, fontWeight: '600'},
  pickAddr: {color: c.subtext, fontSize: 11, fontVariant: ['tabular-nums'], marginTop: 2},
  addAddrRow: {gap: 8, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
  addAddrTitle: {color: c.text, fontSize: 15, fontWeight: '600'},
  addAddrBar: {flexDirection: 'row', alignItems: 'center', gap: 8},
  addAddrInput: {flex: 1, minWidth: 0, backgroundColor: c.input, color: c.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13, fontVariant: ['tabular-nums']},
  addAddrBtn: {backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10},
  addAddrBtnOff: {opacity: 0.5},
  addAddrBtnText: {color: c.onAccent, fontSize: 14, fontWeight: '700'},
  pickRowOff: {opacity: 0.45},
  pickNote: {color: c.subtext, fontSize: 12, marginTop: 2},
  pickSub: {color: c.subtext, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums']},
  addRow: {minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16},
  addToken: {color: c.accent, fontSize: 15, fontWeight: '600'},
  ok: {color: c.success, fontSize: 12, fontFamily: MONO},
  err: {color: c.danger, fontSize: 13},
});

/**
 * The picker's last row: a token by contract address, for one the catalog does not list. What it
 * shows is read from the token on chain; a pasted token goes out only to a whitelisted recipient.
 */
function AddByAddress({onAdd}: {onAdd: (address: string) => Promise<void>}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const network = useNetwork((s) => s.network);
  // 0x…, or on Tron the T… form Tronscan lists a token by.
  const ok = parseAddress(network, text) != null;
  const add = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onAdd(text);
      setText('');
    } catch (e) {
      setErr(
        e instanceof Error && e.message === 'receipt-token'
          ? t('mobile.payments.token_is_position')
          : t('mobile.payments.token_not_found'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.addAddrRow}>
      <Text style={styles.addAddrTitle}>{t('mobile.payments.token_by_address')}</Text>
      <View style={styles.addAddrBar}>
        <TextInput
          style={styles.addAddrInput}
          value={text}
          onChangeText={(v) => {
            setText(v);
            setErr(null);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
        />
        <Pressable style={[styles.addAddrBtn, (!ok || busy) && styles.addAddrBtnOff]} disabled={!ok || busy} onPress={add}>
          <Text style={styles.addAddrBtnText}>{busy ? '…' : t('mobile.payments.token_add')}</Text>
        </Pressable>
      </View>
      {err ? <Text style={styles.err}>{err}</Text> : null}
    </View>
  );
}
