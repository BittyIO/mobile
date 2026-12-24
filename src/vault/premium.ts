/**
 * Premium (vault 1.3.0): a year at a time, bought from the vault's own balance, that halves Bitty's
 * fees on everything the vault pays a protocol for.
 *
 * The vault keeps only when it ends (`premiumUntil`) and when the current run began (`premiumSince`).
 * Every fee-charging adapter asks it and picks its premium rate:
 *   - market trade (Uniswap, adapter 1.1.0+): 0.2% → 0.1%
 *   - limit and TWAP orders (CoW, adapter 1.1.0+): partner fee 0.2% → 0.1%, carried in the appData
 *   - bridge (Across, adapter 1.3.0+): the app sets the fee, 0.1% up to $5 → 0.05% up to $2.50, under
 *     the adapter's ceiling (0.2%, a premium vault's 0.1%)
 *   - earn (Aave, Sky, Lido, adapter 1.3.0+): 5% → 2.5% of the gain earned while premium
 *
 * Bought on one network, it reaches the owner's vaults on the others as a premium pass (vault 1.3.2+,
 * TRON included), which Bitty's server signs and relays (vault/premium-announce).
 *
 * Paid in a guard stablecoin (the guard's yearly price in whole dollars, $99 if unset) or the chain's
 * wrapped coin at the guard's feed. Bought while premium, the year adds after the current end.
 */
import {create} from 'zustand';
import {encodeFunctionData, keccak256, parseAbi, stringToHex, type Address, type Hex} from 'viem';
import {MMKV} from 'react-native-mmkv';
import {apiUrl, isTestnet, NATIVE, publicClientFor, type Network} from '@/core/chain';
import {NETWORKS} from '@/core/network-store';
import {ownerVaultAddress} from './read';
import {knownAssets} from '@/core/assets';
import {bornVault} from './activate';
import {vaultGuard} from '@/core/vault-contracts';
import {relayVaultMulticall, relayVaultWrite, type VaultCall} from './relay';
import {fetchPositions as fetchVaultPositions} from './positions';
import {VAULT_DEFI_ABI} from '@/core/abi';
import {runningVaultVersion, forgetVaultVersion} from './vault-abi';
import {versionAtLeast} from './capabilities';
import {fetchUpgradeTarget} from './manage';

/**
 * Premium is not part of this app, on any platform: nothing sells it, and nothing shows it — no
 * Settings row, no crown, no "half the fee" box, no struck-through rate. A smart wallet that has premium
 * on-chain is still charged its premium fee by the contracts; the app states the fee it pays, as any
 * other fee, without naming premium.
 */
export const PREMIUM_SALE = false;
export const PREMIUM_SHOWN = false;

export const PREMIUM_SINCE = '1.3.0';
/** The first release that takes a premium pass: premium bought on another network reaches it. */
export const PREMIUM_PASS_SINCE = '1.3.2';

/** What each fee is, without premium and with it, in basis points. */
export const SWAP_FEE_BPS = 20;
export const PREMIUM_SWAP_FEE_BPS = 10;
export const BRIDGE_FEE_BPS_NORMAL = 20;
export const PREMIUM_BRIDGE_FEE_BPS = 10;
export const COW_FEE_BPS = 20;
export const PREMIUM_COW_FEE_BPS = 10;
export const YIELD_FEE_BPS = 500;
export const PREMIUM_YIELD_FEE_BPS = 250;

/** The first CoW adapter build whose orders carry the premium partner fee for a premium vault. */
export const COW_PREMIUM_VERSION = 1_001_000n;
/** The first yield and bridge adapter builds with premium rates. */
export const ADAPTER_PREMIUM_VERSION = 1_003_000n;

const DEFAULT_YEARLY_PRICE = 99;
const PRICE_KEY = keccak256(stringToHex('bitty.premium.yearlyPrice'));

const VAULT_ABI = parseAbi([
  'function isPremium() view returns (bool)',
  'function premiumPeriod() view returns (uint64 since, uint64 until)',
  'function buyPremium(address asset) returns (uint64)',
]);
const GUARD_ABI = parseAbi(['function getUint(bytes32 key) view returns (uint256)']);

export type PremiumStatus = {
  /** The vault runs a release that sells premium (1.3.0+). */
  supported: boolean;
  /** It runs a release that takes a premium pass (1.3.2+): premium bought elsewhere reaches it. */
  passes: boolean;
  /** The chain's latest vault release sells it: an older vault can upgrade on the way to buying. */
  offered: boolean;
  /** Its current run, unix seconds; 0 when it never bought any. */
  since: number;
  until: number;
  /** The yearly price in whole US dollars. */
  price: number;
};

export const premiumActive = (s: {until: number} | null | undefined, now = Date.now() / 1000): boolean => !!s && s.until > now;

const keyOf = (vault: Address, network: Network) => `${network}:${vault.toLowerCase()}`;

/** Every vault's status this session has read, so a purchase shows on Trade, Bridge and Earn at once. */
export const usePremiumStore = create<{byKey: Record<string, PremiumStatus>}>(() => ({byKey: {}}));

/** Whether the vault (or, unactivated, the release it will be born on) can buy premium, and its run. */
export async function loadPremium(vault: Address, network: Network): Promise<PremiumStatus> {
  const client = publicClientFor(network);
  const [running, target, price] = await Promise.all([
    runningVaultVersion(vault, network).catch(() => null),
    fetchUpgradeTarget(network),
    client
      .readContract({address: vaultGuard(network), abi: GUARD_ABI, functionName: 'getUint', args: [PRICE_KEY]})
      .then((v) => Number(v) || DEFAULT_YEARLY_PRICE)
      .catch(() => DEFAULT_YEARLY_PRICE),
  ]);
  const supported = versionAtLeast(running, PREMIUM_SINCE);
  // An older vault can buy only where the server offers this app the upgrade (web upgrade-target):
  // a release on the guard is not yet one to move to, and the upgrade cannot be undone.
  const offered = supported || (!!target?.offered && versionAtLeast(target.latest?.version, PREMIUM_SINCE));
  let since = 0;
  let until = 0;
  if (supported) {
    const p = await client.readContract({address: vault, abi: VAULT_ABI, functionName: 'premiumPeriod'}).catch(() => null);
    if (p) {
      since = Number(p[0]);
      until = Number(p[1]);
    }
  }
  const s: PremiumStatus = {supported, passes: versionAtLeast(running, PREMIUM_PASS_SINCE), offered, since, until, price};
  usePremiumStore.setState((st) => ({byKey: {...st.byKey, [keyOf(vault, network)]: s}}));
  return s;
}

// ── One purchase, every network ────────────────────────────────────────────────────────────────

/**
 * The owner's premium wherever they bought it: the latest-ending run among their vaults on every
 * network of the same kind (mainnets, or testnets — their pass signers differ, so test premium never
 * holds on a mainnet). Null when none of them has any.
 */
export type OwnerPremium = {since: number; until: number; network: Network} | null;

const ownerKey = (owner: Address, network: Network) => `${isTestnet(network) ? 'test' : 'main'}:${owner.toLowerCase()}`;
export const useOwnerPremiumStore = create<{byKey: Record<string, OwnerPremium>}>(() => ({byKey: {}}));

/**
 * Read `premiumPeriod` on the owner's vault on each network of `network`'s kind. A vault not
 * deployed there, or on a release without premium, simply answers nothing.
 */
const ownerReadAt = new Map<string, {at: number; best: Promise<OwnerPremium>}>();
/** As {readOwnerPremium}, read at most once a minute: Trade, Bridge, Earn and Settings all ask on focus. */
export function loadOwnerPremium(owner: Address, network: Network, fresh = false): Promise<OwnerPremium> {
  const k = ownerKey(owner, network);
  const last = ownerReadAt.get(k);
  if (!fresh && last && Date.now() - last.at < 60_000) return last.best;
  const best = readOwnerPremium(owner, network);
  ownerReadAt.set(k, {at: Date.now(), best});
  best.catch(() => ownerReadAt.delete(k));
  return best;
}

async function readOwnerPremium(owner: Address, network: Network): Promise<OwnerPremium> {
  const nets = NETWORKS.filter((n) => isTestnet(n) === isTestnet(network));
  const runs = await Promise.all(
    nets.map(async (n) => {
      try {
        const p = await publicClientFor(n).readContract({address: ownerVaultAddress(owner, n), abi: VAULT_ABI, functionName: 'premiumPeriod'});
        return {since: Number(p[0]), until: Number(p[1]), network: n};
      } catch {
        return null;
      }
    }),
  );
  const best = runs.reduce<OwnerPremium>((b, r) => (r && r.until > 0 && (!b || r.until > b.until) ? r : b), null);
  useOwnerPremiumStore.setState((st) => ({byKey: {...st.byKey, [ownerKey(owner, network)]: best}}));
  return best;
}

export function useOwnerPremium(owner: Address | null | undefined, network: Network): OwnerPremium | undefined {
  return useOwnerPremiumStore((st) => (owner ? st.byKey[ownerKey(owner, network)] : undefined));
}

const asked = new Set<string>();
/**
 * Ask the server to carry the owner's premium to their vaults that are behind, once a session: its
 * cron would find the gap anyway, this just brings it sooner. Fire and forget.
 *
 * Named by the vault that HAS the premium, on its network (`from`): the server reads the run from
 * that vault and relays a pass to every other vault of the owner's. Named by the vault that is
 * behind, it finds no premium there and does nothing.
 */
export async function requestPremiumPass(owner: Address, from: Network): Promise<boolean> {
  const k = `${from}:${owner.toLowerCase()}`;
  if (asked.has(k)) return false;
  asked.add(k);
  // Taken only when the server took it (202): a failed call is asked again on the next focus,
  // rather than leaving the vault behind until the cron.
  const ok = await fetch(apiUrl(`/api/vaults/premium-pass?vault=${ownerVaultAddress(owner, from)}`, from), {method: 'POST'})
    .then((r) => r.ok)
    .catch(() => false);
  if (!ok) asked.delete(k);
  return ok;
}

/** The status last read for this vault, or null before the first read. */
export function usePremiumStatus(vault: Address | null | undefined, network: Network): PremiumStatus | null {
  return usePremiumStore((st) => (vault ? st.byKey[keyOf(vault, network)] ?? null : null));
}

/**
 * Asked of the vault at the moment an order or bridge is built, not from the cache: the adapter
 * reads it live, and an order signed at the wrong rate is refused.
 */
export async function isPremiumNow(vault: Address, network: Network): Promise<boolean> {
  return publicClientFor(network)
    .readContract({address: vault, abi: VAULT_ABI, functionName: 'isPremium'})
    .catch(() => false);
}

/**
 * Buy a year in `coin`, its withdrawals in front, in one transaction. The vault's own upgrade rides in
 * front of all of it when the vault is still on a release without premium (the user has just said yes
 * to it by buying). Resolves with the transaction hash.
 */
export async function buyPremium(o: {
  account: Parameters<typeof relayVaultWrite>[0]['account'];
  vault: Address;
  network: Network;
  coin: PremiumCoin;
  upgradeVault: boolean;
}): Promise<Hex> {
  const calls: VaultCall[] = [
    ...o.coin.withdraws.map((w) => ({abi: VAULT_DEFI_ABI, functionName: 'withdraw', args: [w.protocol, w.asset, w.amount]})),
    {abi: VAULT_ABI, functionName: 'buyPremium', args: [o.coin.asset]},
  ];
  const {hash} = await relayVaultMulticall({
    account: o.account,
    vault: o.vault,
    network: o.network,
    calls,
    stableCoin: o.coin.feeCoin,
    pinFee: true,
    upgradeVault: o.upgradeVault,
  });
  if (o.upgradeVault) forgetVaultVersion(o.vault, o.network);
  return hash;
}

// ── Bought with the next operation ─────────────────────────────────────────────────────────────

const optStore = new MMKV({id: 'bitty.premium'});

/**
 * The Premium box over each confirm button: ticked, the operation buys a year of premium with it and
 * runs at the premium fee. Unticked by default; the choice is remembered, on this phone, for every
 * page and vault, until it is ticked again.
 */
export const usePremiumOptIn = create<{on: boolean; set: (on: boolean) => void}>((set) => ({
  on: optStore.getBoolean('buyWithNext') ?? false,
  set: (on) => {
    optStore.set('buyWithNext', on);
    set({on});
  },
}));

/** A withdrawal from a position that has to come out before premium can be paid in its coin. */
export type PremiumWithdraw = {protocol: Address; asset: Address; amount: bigint};

/**
 * One coin premium could be paid in, and how: what the vault holds of it free, what more sits in a
 * position that can be withdrawn in the same transaction (Aave, Sky — not Lido, whose withdrawal
 * waits in a queue), and the withdrawals that make up the difference.
 */
export type PremiumCoin = {
  asset: Address;
  symbol: string;
  decimals: number;
  /** What the vault holds, in whole units: free, and in positions it can take out at once. */
  free: number;
  inPositions: number;
  /** It can pay: free and withdrawable together cover the price (and the fee, when it bills it). */
  can: boolean;
  withdraws: PremiumWithdraw[];
  /** The coin the relay fee is billed in. */
  feeCoin: Address;
};

const BAL_ABI = parseAbi(['function balanceOf(address) view returns (uint256)']);

/**
 * Every coin premium may be paid in — the guard's stablecoins, and the chain's coin as the vault holds
 * it (wrapped) at `nativeUsd`, 2% kept over for the guard's feed — with what the vault has of each,
 * free and in positions, and the withdrawals that would pay it. The relay fee is billed in another
 * coin the vault holds a dollar of free; failing that, in the coin paid with, a dollar more of it
 * taken out.
 */
export async function premiumCoins(vault: Address, network: Network, price: number, nativeUsd: number): Promise<PremiumCoin[]> {
  const stables = knownAssets(network).filter((a) => a.kind === 'stable');
  const [born, positions] = await Promise.all([bornVault(network), fetchVaultPositions(vault, network).catch(() => [] as Awaited<ReturnType<typeof fetchVaultPositions>>)]);
  const base = [
    ...stables.map((a) => ({asset: a.address as Address, symbol: a.symbol, decimals: a.decimals, usd: 1, keep: 1})),
    ...(born ? [{asset: born.weth, symbol: NATIVE[network].symbol, decimals: NATIVE[network].decimals, usd: nativeUsd, keep: 1.02}] : []),
  ];
  const rs = await publicClientFor(network).multicall({
    allowFailure: true,
    contracts: base.map((c) => ({address: c.asset, abi: BAL_ABI, functionName: 'balanceOf' as const, args: [vault] as const})),
  });
  const instant = positions.filter((p) => !/lido/i.test(p.protocolName));
  const coins = base.map((c, i) => {
    const freeRaw = rs[i].status === 'success' ? (rs[i].result as bigint) : 0n;
    const pos = instant.filter((p) => p.asset.toLowerCase() === c.asset.toLowerCase());
    const posRaw = pos.reduce((n, p) => n + p.raw, 0n);
    return {...c, freeRaw, pos, posRaw};
  });
  const unit = (c: (typeof coins)[number]) => 10n ** BigInt(c.decimals);
  /** The price in the coin's own units, rounded up; null when it has no price. */
  const costRaw = (c: (typeof coins)[number], usd: number): bigint | null =>
    c.usd > 0 ? BigInt(Math.ceil((usd * c.keep / c.usd) * 10 ** Math.min(c.decimals, 12))) * 10n ** BigInt(Math.max(c.decimals - 12, 0)) : null;
  const freeUsd = (c: (typeof coins)[number]) => (Number(c.freeRaw) / Number(unit(c))) * c.usd;

  return coins.map((c) => {
    const otherFee = coins.find((o) => o.asset !== c.asset && freeUsd(o) >= 1);
    const cost = costRaw(c, price + (otherFee ? 0 : 1));
    const short = cost == null ? 0n : cost > c.freeRaw ? cost - c.freeRaw : 0n;
    const withdraws: PremiumWithdraw[] = [];
    let left = short;
    for (const p of c.pos) {
      if (left <= 0n) break;
      const take = p.raw < left ? p.raw : left;
      withdraws.push({protocol: p.protocol, asset: c.asset, amount: take});
      left -= take;
    }
    return {
      asset: c.asset,
      symbol: c.symbol,
      decimals: c.decimals,
      free: Number(c.freeRaw) / Number(unit(c)),
      inPositions: Number(c.posRaw) / Number(unit(c)),
      can: cost != null && left <= 0n,
      withdraws,
      feeCoin: otherFee?.asset ?? c.asset,
    };
  });
}

/** The coin to pay in unasked: a stablecoin before the chain's coin, the most held first. */
export async function pickPremiumCoin(vault: Address, network: Network, price: number, nativeUsd: number): Promise<PremiumCoin | null> {
  const all = await premiumCoins(vault, network, price, nativeUsd);
  const wrappedSym = NATIVE[network].symbol;
  return (
    all
      .filter((c) => c.can)
      .sort((a, b) => Number(a.symbol === wrappedSym) - Number(b.symbol === wrappedSym) || b.free + b.inPositions - (a.free + a.inPositions))[0] ?? null
  );
}

/** The calls that buy premium in `coin`: its withdrawals first, then the purchase. */
export function premiumCalls(coin: PremiumCoin): Hex[] {
  return [
    ...coin.withdraws.map((w) => encodeFunctionData({abi: VAULT_DEFI_ABI, functionName: 'withdraw', args: [w.protocol, w.asset, w.amount]})),
    encodeFunctionData({abi: VAULT_ABI, functionName: 'buyPremium', args: [coin.asset]}),
  ];
}

/**
 * Buy on its own and wait for it to land: for an order, which is a signature the CoW code checks
 * against the vault's premium when it is posted, so the premium has to be on chain first.
 */
export async function buyPremiumAndWait(o: {
  account: Parameters<typeof relayVaultWrite>[0]['account'];
  vault: Address;
  network: Network;
  coin: PremiumCoin;
  upgradeVault: boolean;
}): Promise<void> {
  const hash = await buyPremium(o);
  await publicClientFor(o.network).waitForTransactionReceipt({hash, timeout: 180_000});
  await loadPremium(o.vault, o.network);
}
