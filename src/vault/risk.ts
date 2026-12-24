/**
 * Owner risk & controls — the vault's risk surface, plus the locks.
 *
 *  Risk is three numbers, none of which can be lifted:
 *   - timelock: seconds a LOOSENING of anything deferred waits out (tightening is immediate).
 *     1 to 30 days.
 *   - sendDailyAllowance: the ceiling on what regular sends may move per rolling day, in whole USD,
 *     1 to 10,000. Regular sends are held to stablecoins.
 *   - marketTradeDailyLossAllowance: what market trades may lose against oracle value per rolling
 *     day, in whole USD, 1 to 10,000 — a leaked key selling into a pool it set up loses value
 *     without sending anything. Kept apart from the send cap so neither uses up the other.
 *  From vault {ZERO_ALLOWANCE_SINCE} either allowance may also be 0, which turns regular sends or
 *  market trading off; an older vault refuses 0. A vault that never set one reads 1 day and 10,000
 *  (see {RISK_BOUNDS}), except one created on {NEW_VAULT_DEFAULTS_VERSION} or later, which starts
 *  with regular sends at 0 and market-trade loss at {NEW_VAULT_LOSS_ALLOWANCE}. The contract refuses
 *  anything outside the bounds.
 *  Each setter writes only its field (the others go in as UNCHANGED = type(uint256).max).
 *
 *  From vault {OPEN_RISK_SINCE} (deployed as 1.2.0) a vault starts OPEN: a timelock of 0 and no
 *  limit ({NO_LIMIT}) on either allowance, which the owner tightens by setting numbers. The timelock
 *  is then 0 or 1 to 30 days, an allowance 0 to {MAX_DAILY_ALLOWANCE} or no limit, and a timelock
 *  above 0 needs both allowances to be numbers (see {riskBoundsFor}).
 *
 *  The locks, which the risk numbers exist to serve:
 *   - emergencyLock(): freeze the risk surface where it stands. Instant, reversible. For the moment
 *     the owner believes the key is in someone else's hands: money then reaches only what was
 *     vetted before, and nothing can be reconfigured in either direction.
 *   - unlock(): release an emergency lock. Instant — a delayed release just locks the owner out.
 *   - foreverLock(escapeRecipientId): the same freeze with no way back, by any key, ever. The answer
 *     to a key that is gone rather than merely suspect. Afterwards a whitelisted recipient is the
 *     only way money leaves, so it names one the vault can pay right now and is refused without.
 *
 * All relayed & gasless, Face-ID-gated at signing.
 */
import type {Address, Hex} from 'viem';
import {apiUrl, publicClientFor, type Network} from '@/core/chain';
import {useCallback, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {VAULT_RISK_ABI, WHITELIST_STATUS} from '@/core/abi';
import {runningVaultVersion} from './vault-abi';
import {bornVault, NEW_VAULT_DEFAULTS_VERSION, NEW_VAULT_LOSS_ALLOWANCE} from './activate';
import {relayVaultWrite} from './relay';
import {MAX_DAILY_ALLOWANCE, NO_LIMIT, OPEN_RISK_SINCE, versionAtLeast} from './capabilities';
import {readPendingChanges, type PendingChangesRead} from './pending-changes';
import {fetchWhitelist, readWhitelist, type PayeeChain, type WhitelistedRecipient} from './payments';

type Acct = Parameters<typeof relayVaultWrite>[0]['account'];

/** Leave a RiskSettings field untouched. */
const UNCHANGED = (1n << 256n) - 1n; // type(uint256).max

/**
 * What the vault accepts for each risk number (MIN_RISK_TIMELOCK, MAX_RISK_TIMELOCK and the two
 * MAX_*_DAILY_*_ALLOWANCE constants in the vault).
 */
export const RISK_BOUNDS: Record<'timelock' | 'sendDailyAllowance' | 'marketTradeDailyLossAllowance', {min: bigint; max: bigint}> = {
  timelock: {min: 86_400n, max: 30n * 86_400n},
  sendDailyAllowance: {min: 1n, max: 10_000n},
  marketTradeDailyLossAllowance: {min: 1n, max: 10_000n},
};

/** {OPEN_RISK_SINCE} as the vault's own number. */
const OPEN_RISK_VERSION = BigInt(1_001_001);

/** Whether a vault on `version` starts open and takes a 0 timelock and no-limit allowances. */
export const isOpenRiskVersion = (version: string | null | undefined): boolean => versionAtLeast(version, OPEN_RISK_SINCE);

/**
 * What a vault on `version` accepts: {RISK_BOUNDS} before {OPEN_RISK_SINCE}; from it, a timelock
 * of 0 as well (min 0, though 1 to 23 hours stay refused), and allowances up to
 * {MAX_DAILY_ALLOWANCE}, with {NO_LIMIT} beside them.
 */
export function riskBoundsFor(version: string | null | undefined, field: RiskField): {min: bigint; max: bigint} {
  if (!isOpenRiskVersion(version)) {
    // From 1.0.5 a daily limit may be $0 (that one turned off), though not yet no-limit.
    if (field !== 'timelock' && versionAtLeast(version, ZERO_ALLOWANCE_SINCE)) return {...RISK_BOUNDS[field], min: 0n};
    return RISK_BOUNDS[field];
  }
  return field === 'timelock' ? {min: 0n, max: RISK_BOUNDS.timelock.max} : {min: 0n, max: MAX_DAILY_ALLOWANCE};
}

/**
 * The first vault release that takes a security delay shorter than a day: from it, any delay from 0
 * to 30 days (MIN_RISK_TIMELOCK became LEGACY_RISK_TIMELOCK, no longer a floor). Before it, a delay
 * is none or 1 to 30 days (RiskTimelockTooShort).
 */
export const SHORT_DELAY_SINCE = '1.3.1';

/** Whether a vault on `version` takes a delay under a day (a few minutes, to try the delay out). */
export const takesShortDelay = (version: string | null | undefined): boolean => versionAtLeast(version, SHORT_DELAY_SINCE);

/** Whether `value` is one the vault refuses for `field`, on an open release, under TimelockNeedsLimits. */
export function needsLimits(values: Record<RiskField, bigint>): boolean {
  return values.timelock > 0n && (values.sendDailyAllowance === NO_LIMIT || values.marketTradeDailyLossAllowance === NO_LIMIT);
}

/** The first vault release that accepts an allowance of 0 (regular sends or market trading off). */
export const ZERO_ALLOWANCE_SINCE = '1.0.5';

/** Whether a vault on `version` accepts an allowance of 0. */
export function allowsZeroAllowance(version: string | null): boolean {
  if (!version) return false;
  const a = version.split('.').map(Number);
  const b = ZERO_ALLOWANCE_SINCE.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i];
  return true;
}

export type RiskConfig = {
  /**
   * False for a failed read, or an un-activated vault born on a release older than
   * {NEW_VAULT_DEFAULTS_VERSION}: every number is then 0 and means nothing. An un-activated vault
   * born on that release or later reads what it will start with, since nothing else can set it.
   */
  read: boolean;
  /**
   * The vault (or, not activated yet, the release it will be born on) is {OPEN_RISK_SINCE} or
   * later: a timelock of 0 is real rather than unset, and an allowance may read {NO_LIMIT}.
   */
  open?: boolean;
  timelock: bigint; // seconds
  /** Whole USD regular sends may move per day; 0 = regular sends are off. */
  sendDailyAllowance: bigint;
  /** Whole USD market trades may lose against oracle value per day; 0 = market trading is off. */
  marketTradeDailyLossAllowance: bigint;
  /**
   * A loosening still waiting out the timelock: the value it will take and when (unix seconds).
   * A tightening never waits, so it never shows here.
   */
  pending: Partial<Record<RiskField, {value: bigint; at: bigint}>>;
};

/** 0 unlocked, 1 emergency locked, 2 locked for ever — the contract's own numbering. */
export type LockLevel = 0 | 1 | 2;

const zeroRisk = (): RiskConfig => ({read: false, timelock: 0n, sendDailyAllowance: 0n, marketTradeDailyLossAllowance: 0n, pending: {}});

/**
 * What a vault with no code yet will start with, when the release it will be born on writes its own
 * starting risk (from {NEW_VAULT_DEFAULTS_VERSION}): a day's timelock, regular sends off, and a
 * market-trade loss allowance below the ceiling. Null for an older release, a vault that already has
 * code, or when the chain cannot be read — those are told apart from real numbers by `read: false`.
 *
 * Without it the screens took an un-activated vault for one with the largest allowance, and offered
 * a send that rides on activation only for the vault to refuse it.
 */
async function bornRisk(vault: Address, network: Network): Promise<RiskConfig | null> {
  try {
    const code = await publicClientFor(network).getBytecode({address: vault});
    if (code && code !== '0x') return null;
    const born = await bornVault(network);
    if (!born || born.version < NEW_VAULT_DEFAULTS_VERSION) return null;
    // From 1.1.1 a vault is born open: no timelock and no limit on either allowance.
    if (born.version >= OPEN_RISK_VERSION)
      return {read: true, open: true, timelock: 0n, sendDailyAllowance: NO_LIMIT, marketTradeDailyLossAllowance: NO_LIMIT, pending: {}};
    return {
      read: true,
      timelock: RISK_BOUNDS.timelock.min,
      sendDailyAllowance: 0n,
      marketTradeDailyLossAllowance: NEW_VAULT_LOSS_ALLOWANCE,
      pending: {},
    };
  } catch {
    return null;
  }
}

/**
 * The risk numbers in force; for an un-activated vault, what it will start with where that is known
 * (see {bornRisk}). Zeros otherwise, or on a failed read.
 */
export async function getRiskConfig(vault: Address, network: Network): Promise<RiskConfig> {
  try {
    const client = publicClientFor(network);
    const [[timelock, sendDailyAllowance, marketTradeDailyLossAllowance], changes, version] = await Promise.all([
      client.readContract({address: vault, abi: VAULT_RISK_ABI, functionName: 'riskSettings'}),
      // The pending read is extra information, never a reason to show nothing.
      readPendingChanges(vault, network).catch(() => null),
      runningVaultVersion(vault, network).catch(() => null),
    ]);
    const pending: RiskConfig['pending'] = {};
    if (changes?.timelockAt) pending.timelock = {value: changes.timelock, at: changes.timelockAt};
    if (changes?.sendDailyAllowanceAt) pending.sendDailyAllowance = {value: changes.sendDailyAllowance, at: changes.sendDailyAllowanceAt};
    if (changes?.marketTradeDailyLossAllowanceAt)
      pending.marketTradeDailyLossAllowance = {value: changes.marketTradeDailyLossAllowance, at: changes.marketTradeDailyLossAllowanceAt};
    return {read: true, open: isOpenRiskVersion(version), timelock, sendDailyAllowance, marketTradeDailyLossAllowance, pending};
  } catch {
    return (await bornRisk(vault, network)) ?? zeroRisk();
  }
}

/**
 * What the owner has turned off by setting an allowance to 0: regular sends, market trading. Read
 * from the vault on every focus, so a change made on another device shows on return. Both false
 * until the read lands, or when it fails — the vault still refuses what is off.
 */
export function useAllowancesOff(vault: Address | null | undefined, network: Network) {
  // `marketUnlimited`: no market loss limit ({NO_LIMIT}, from 1.1.1), so market trades are not
  // priced and a token without a price feed can still be swapped. False until read.
  const [off, setOff] = useState({sends: false, marketTrades: false, marketUnlimited: false});
  useFocusEffect(
    useCallback(() => {
      if (!vault) return setOff({sends: false, marketTrades: false, marketUnlimited: false});
      let live = true;
      getRiskConfig(vault, network).then((r) => {
        if (live && r.read)
          setOff({
            sends: r.sendDailyAllowance === 0n,
            marketTrades: r.marketTradeDailyLossAllowance === 0n,
            marketUnlimited: r.marketTradeDailyLossAllowance === NO_LIMIT,
          });
      });
      return () => {
        live = false;
      };
    }, [vault, network]),
  );
  return off;
}

/** Whether the vault accepts an allowance of 0, from its running version. False until known. */
export function useAllowsZeroAllowance(vault: Address | null | undefined, network: Network): boolean {
  const [ok, setOk] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!vault) return setOk(false);
      let live = true;
      runningVaultVersion(vault, network).then((v) => live && setOk(allowsZeroAllowance(v)));
      return () => {
        live = false;
      };
    }, [vault, network]),
  );
  return ok;
}

/** The lock level. 0 on a failed read — the screen then simply offers the unlocked controls. */
export async function getLockLevel(vault: Address, network: Network): Promise<LockLevel> {
  try {
    const client = publicClientFor(network);
    const level = (await client.readContract({
      address: vault,
      abi: VAULT_RISK_ABI,
      functionName: 'lockLevel',
    })) as number;
    return (level === 1 || level === 2 ? level : 0) as LockLevel;
  } catch {
    return 0;
  }
}

export type RiskField = 'timelock' | 'sendDailyAllowance' | 'marketTradeDailyLossAllowance';

/** New values for some risk fields; a field left out stays as it is. */
export type RiskChanges = Partial<Record<RiskField, bigint>>;

/**
 * Write every changed risk field in ONE transaction — one Face ID, one fee — leaving the rest
 * UNCHANGED. Tightenings apply at once and loosenings wait out the timelock, field by field, exactly
 * as separate writes would; batching changes nothing on chain but the count.
 */
export async function updateRiskSettings(o: {
  account: Acct;
  vault: Address;
  network: Network;
  changes: RiskChanges;
  stableCoin: Address;
}): Promise<Hex> {
  const v = (f: RiskField) => o.changes[f] ?? UNCHANGED;
  const {hash} = await relayVaultWrite({
    account: o.account,
    vault: o.vault,
    network: o.network,
    abi: VAULT_RISK_ABI,
    functionName: 'updateRisk',
    args: [
      {
        timelock: v('timelock'),
        sendDailyAllowance: v('sendDailyAllowance'),
        marketTradeDailyLossAllowance: v('marketTradeDailyLossAllowance'),
      },
    ],
    stableCoin: o.stableCoin,
  });
  return hash;
}

type LockArgs = {account: Acct; vault: Address; network: Network; stableCoin: Address};

const lockWrite = async (
  o: LockArgs,
  functionName: 'emergencyLock' | 'unlock' | 'foreverLock',
  args: readonly unknown[] = [],
): Promise<Hex> => {
  const {hash} = await relayVaultWrite({
    account: o.account,
    vault: o.vault,
    network: o.network,
    abi: VAULT_RISK_ABI,
    functionName,
    args,
    stableCoin: o.stableCoin,
  });
  return hash;
};

/** Freeze the vault's risk surface where it stands. Instant and reversible. */
export const emergencyLock = (o: LockArgs) => lockWrite(o, 'emergencyLock');
/** Release an emergency lock. Refused once locked for ever. */
export const unlockVault = (o: LockArgs) => lockWrite(o, 'unlock');
/**
 * Freeze the vault's risk surface for good. There is no way back, by any key, ever.
 * `escapeRecipientId` is the whitelisted entry money can still leave through — see {fetchEscapeIds}.
 */
export const foreverLock = (o: LockArgs & {escapeRecipientId: string}) =>
  lockWrite(o, 'foreverLock', [BigInt(o.escapeRecipientId)]);

/** Wrap native ETH the vault holds into WETH. */
export async function wrapNative(o: {
  account: Acct;
  vault: Address;
  network: Network;
  stableCoin: Address;
}): Promise<Hex> {
  const {hash} = await relayVaultWrite({
    account: o.account,
    vault: o.vault,
    network: o.network,
    abi: VAULT_RISK_ABI,
    functionName: 'wrapNative',
    args: [],
    stableCoin: o.stableCoin,
  });
  return hash;
}

/** Sweep an asset's idle balance into its configured auto-yield route now. */
export async function triggerAutoYield(o: {
  account: Acct;
  vault: Address;
  network: Network;
  asset: Address;
  stableCoin: Address;
}): Promise<Hex> {
  const {hash} = await relayVaultWrite({
    account: o.account,
    vault: o.vault,
    network: o.network,
    abi: VAULT_RISK_ABI,
    functionName: 'autoYield',
    args: [o.asset],
    stableCoin: o.stableCoin,
  });
  return hash;
}

/**
 * One change the vault has been told to make and has not made yet — the thing a leaked key would
 * queue, and the owner has until `at` to notice and lock against.
 */
export type PendingChange =
  /** `from`: the value in force now, which `value` replaces at `at`; absent when it could not be read. */
  | {kind: RiskField | 'gasBudgetDaily' | 'maxFeePerOp'; value: bigint; at: bigint; from?: bigint}
  | {kind: 'newOwner'; address: Address; at: bigint}
  | {kind: 'newAssetManager'; address: Address; perms: number; at: bigint}
  /** `chain`: where the payee is paid (vault/payments), which decides how its address is written. */
  | {kind: 'whitelistAdd' | 'whitelistRemove'; address: Address; at: bigint; id: string; chain?: PayeeChain};

/**
 * Everything in flight, soonest first: the vault's own `pendingChanges()` slot read, plus the address
 * book entries still maturing or queued for removal, which the contract leaves out of that read and
 * reports per entry. What could not be read is left out, so an empty answer may be a failed one:
 * see {readPendingOrNull} where that matters.
 */
export async function getPendingChanges(vault: Address, network: Network): Promise<PendingChange[]> {
  const [p, book] = await Promise.all([
    readPendingChanges(vault, network).catch(() => null),
    // Every entry: a payee added on another network waits out the delay as one here does.
    fetchWhitelist(vault, network, {all: true}),
  ]);
  return pendingOf(vault, network, p, book);
}

/** The same, but null when any of it could not be read. Nothing waits in a vault not activated yet. */
export async function readPendingOrNull(vault: Address, network: Network): Promise<PendingChange[] | null> {
  try {
    const [p, book] = await Promise.all([readPendingChanges(vault, network), readWhitelist(vault, network)]);
    return await pendingOf(vault, network, p, book.filter((e) => e.status !== WHITELIST_STATUS.removed));
  } catch {
    const code = await publicClientFor(network).getBytecode({address: vault}).catch(() => null);
    return code === undefined || code === '0x' ? [] : null;
  }
}

async function pendingOf(vault: Address, network: Network, p: PendingChangesRead | null, book: WhitelistedRecipient[]): Promise<PendingChange[]> {
  const out: PendingChange[] = [];
  if (p) {
    const limits = (['timelock', 'sendDailyAllowance', 'marketTradeDailyLossAllowance', 'gasBudgetDaily', 'maxFeePerOp'] as const).filter(
      (k) => p[`${k}At`],
    );
    // What each limit is NOW, so a row reads "from → to": the new value alone did not say whether a
    // change loosened anything, which is the one thing the owner looks at a pending change to learn.
    // Read only when a limit is waiting, and never a reason to show nothing.
    const now = limits.length ? await currentLimits(vault, network, limits) : {};
    for (const k of limits) out.push({kind: k, value: p[k], at: p[`${k}At`], from: now[k]});
    if (p.newOwnerReadyAt) out.push({kind: 'newOwner', address: p.newOwner, at: p.newOwnerReadyAt});
    if (p.newAssetManagerAt)
      out.push({kind: 'newAssetManager', address: p.newAssetManager, perms: p.newAssetManagerPerms, at: p.newAssetManagerAt});
  }
  for (const e of book) {
    if (e.status === WHITELIST_STATUS.pending && e.effectiveAt)
      out.push({kind: 'whitelistAdd', address: e.recipientAddress as Address, at: BigInt(e.effectiveAt), id: e.id, chain: e.chain});
    if (e.status === WHITELIST_STATUS.removalQueued && e.removeAt)
      out.push({kind: 'whitelistRemove', address: e.recipientAddress as Address, at: BigInt(e.removeAt), id: e.id, chain: e.chain});
  }
  // A change whose time has come is in force, not pending, whatever the read says: the vault applies
  // it lazily, on its next write, and its delegate slot keeps answering with the old entry until then
  // (the other slots already drop it). Shown, it was a ring stuck at 0s with a Cancel that could no
  // longer cancel anything.
  const now = BigInt(Math.floor(Date.now() / 1000));
  return out.filter((c) => c.at > now).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** The values in force for the limits asked about; a field is left out when its read fails. */
async function currentLimits(
  vault: Address,
  network: Network,
  kinds: readonly (RiskField | 'gasBudgetDaily' | 'maxFeePerOp')[],
): Promise<Partial<Record<RiskField | 'gasBudgetDaily' | 'maxFeePerOp', bigint>>> {
  const risk = kinds.some((k) => k !== 'gasBudgetDaily' && k !== 'maxFeePerOp');
  const gas = kinds.some((k) => k === 'gasBudgetDaily' || k === 'maxFeePerOp');
  // Required lazily: stableCoinAsGas sits above this file in the import graph.
  const {getStableCoinAsGasConfig} = require('./stableCoinAsGas') as typeof import('./stableCoinAsGas');
  const [r, g] = await Promise.all([
    risk
      ? publicClientFor(network)
          .readContract({address: vault, abi: VAULT_RISK_ABI, functionName: 'riskSettings'})
          .catch(() => null)
      : null,
    gas ? getStableCoinAsGasConfig(vault, network).catch(() => null) : null,
  ]);
  const out: Partial<Record<RiskField | 'gasBudgetDaily' | 'maxFeePerOp', bigint>> = {};
  if (r) [out.timelock, out.sendDailyAllowance, out.marketTradeDailyLossAllowance] = r;
  if (g) {
    out.gasBudgetDaily = g.dailyLimit;
    if (g.maxFeePerOp != null) out.maxFeePerOp = g.maxFeePerOp;
  }
  return out;
}

/** A change as the server writes it: numbers as strings. */
export type ServedChange = {kind: PendingChange['kind']; value?: string; address?: Address; perms?: number; id?: string};
export type ServedDelay = ServedChange & {queuedAt: number; effectiveAt: number; txHash: string};
export type ServedStrengthening = {kind: string; at: number; txHash: string; from?: string; value?: string | number; change?: ServedChange};

/** One served change, taking effect at `at`; null when what its kind needs is not there. */
export function changeFrom(c: ServedChange, at: bigint): PendingChange | null {
  switch (c.kind) {
    case 'newOwner':
      return c.address ? {kind: c.kind, address: c.address, at} : null;
    case 'newAssetManager':
      return c.address ? {kind: c.kind, address: c.address, perms: c.perms ?? 0, at} : null;
    case 'whitelistAdd':
    case 'whitelistRemove':
      return c.address ? {kind: c.kind, address: c.address, id: c.id ?? '', at} : null;
    default:
      return c.value != null ? {kind: c.kind, value: BigInt(c.value), at} : null;
  }
}

export const delaysFrom = (rows: ServedDelay[]): TimelockHistoryItem[] =>
  rows.flatMap((r) => {
    const change = changeFrom(r, BigInt(r.effectiveAt));
    return change ? [{...change, queuedAt: r.queuedAt, effectiveAt: r.effectiveAt, txHash: r.txHash}] : [];
  });

export const strengthenedFrom = (rows: ServedStrengthening[]): SecurityHistoryItem[] =>
  rows.flatMap((r): SecurityHistoryItem[] => {
    const meta = {at: r.at, txHash: r.txHash};
    if (r.kind === 'lock') return [{kind: 'lock', level: Number(r.value ?? 0), ...meta}];
    if (r.kind === 'cancel') {
      const change = r.change ? changeFrom(r.change, BigInt(r.at)) : null;
      return change ? [{kind: 'cancel', change, ...meta}] : [];
    }
    if ((r.kind === 'timelock' || r.kind === 'sendDailyAllowance' || r.kind === 'marketTradeDailyLossAllowance') && r.from != null && r.value != null)
      return [{kind: r.kind, from: BigInt(r.from), value: BigInt(r.value), ...meta}];
    return [];
  });

/** A queued change that went through: what it was, and when it was queued and took effect. */
export type TimelockHistoryItem = PendingChange & {queuedAt: number; effectiveAt: number; txHash: string};

/**
 * The vault's queued changes that took effect, newest first — the server works them out from the
 * vault's pending state after each of its transactions (`/vaults/timelock-history`), since the chain
 * records no event when a change takes effect. Null when the server cannot say.
 */
export async function fetchTimelockHistory(vault: Address, network: Network): Promise<TimelockHistoryItem[] | null> {
  try {
    const res = await fetch(apiUrl(`/api/ethereum/vaults/timelock-history/${vault}`, network));
    if (!res.ok) return null;
    return delaysFrom(((await res.json()) as {data?: ServedDelay[]}).data ?? []);
  } catch {
    return null;
  }
}

/** One strengthening, taking effect at once: a stricter risk number, a lock, or a waiting change called off. */
export type SecurityHistoryItem =
  | {kind: 'timelock' | 'sendDailyAllowance' | 'marketTradeDailyLossAllowance'; from: bigint; value: bigint; at: number; txHash: string}
  | {kind: 'lock'; level: number; at: number; txHash: string}
  | {kind: 'cancel'; change: PendingChange; at: number; txHash: string};

/**
 * What made the vault stricter, newest first (web: /api/vaults/security-history) — the other half of
 * fetchTimelockHistory, which lists what loosened it after waiting. Null when the server could not say.
 */
export async function fetchSecurityHistory(vault: Address, network: Network): Promise<SecurityHistoryItem[] | null> {
  try {
    const res = await fetch(apiUrl(`/api/ethereum/vaults/security-history/${vault}`, network));
    if (!res.ok) return null;
    return strengthenedFrom(((await res.json()) as {data?: ServedStrengthening[]}).data ?? []);
  } catch {
    return null;
  }
}
/**
 * Where the vault keeps its own count of today's plain sends. No view returns it, so it is read
 * straight from storage: {VaultStorage} sits at the ERC-7201 root `bitty.storage.vault.main`, and
 * the pair `ownerSendPeriodStart` (uint64, low 8 bytes) · `ownerSentInPeriod` (uint128, the 16
 * above) packs into the struct's eighth slot — after the head slot, two mappings, the three
 * {RiskConfig} slots and `nextWhitelistedRecipientId`. Fields are only ever appended, so the slot
 * holds on every release; the one after it is the trade-loss pair, which a live vault confirms.
 */
const SEND_PERIOD_SLOT = `0x${(0x17e3e73c9899a2a21e7ae5b2fc286a77d4903c0979f27baf0730ce5db138e400n + 7n).toString(16).padStart(64, '0')}` as Hex;
const DAY = 86_400;

/**
 * What plain sends have used of the daily allowance: dollars (each stablecoin counted at one, as
 * the vault meters them) and when that period ends, in unix seconds. The vault's period is 24 hours
 * from the first send in it, not a calendar day, so once it has run the count reads 0 — as the
 * vault itself resets it at the next send. Null when the read fails.
 */
export async function readSentToday(vault: Address, network: Network): Promise<{usd: number; resetsAt: number | null} | null> {
  try {
    const word = await publicClientFor(network).getStorageAt({address: vault, slot: SEND_PERIOD_SLOT});
    const w = word ? BigInt(word) : 0n;
    const start = Number(w & 0xffffffffffffffffn);
    const sent = (w >> 64n) & ((1n << 128n) - 1n);
    if (start === 0 || Date.now() / 1000 >= start + DAY) return {usd: 0, resetsAt: null};
    return {usd: Number(sent) / 1e18, resetsAt: start + DAY};
  } catch {
    return null;
  }
}
