import {BaseError, ContractFunctionZeroDataError, parseAbi, type Address, type Hex} from 'viem';
import {isTronNetwork, NATIVE, publicClientFor, type Network} from '@/core/chain';
import {adapterByName} from '@/core/protocols';
import {getTronUnstake, TRON_STAKE} from './tron-stake';
import {relayVaultWrite} from './relay';
import type {VaultWriteBase} from '@/components/useVaultWrite';

/**
 * Lido's withdrawal queue, as the vault sees it.
 *
 * A withdraw from Lido does not hand back ETH: it files a request in Lido's queue, which finalizes
 * some days later, and only then can the vault claim it — as WETH, back into its balance. Until
 * the claim the ETH is in neither the position nor the balance, so a page that did not show the
 * queue showed the money as simply gone. The same reads and the same claim as the web.
 */

/**
 * Lido's unstETH (withdrawal queue NFT) per chain; none where Lido is not deployed. Only a fallback
 * for when the adapter cannot be read: the queue is the adapter's own `unstETH()`, because on Sepolia
 * the guard runs adapters on two different Lidos (Bitty's own and the public one), and a vault's
 * requests sit in whichever queue its adapter staked through.
 */
const UNSTETH_ADDRESS: Partial<Record<Network, Address>> = {
  mainnet: '0x889edC2eDab5f40e902b864aD4d7AdE8E412F9B1',
  // Bitty's own Sepolia Lido, which the current Lido adapter stakes into. Its queue finalizes only
  // when an oracle report is sent (contracts sepolia-protocols/lido/run.sh report).
  sepolia: '0x53F86703Dc96EE8a07A6a0040f8C41d065c737B4',
  // Our stand-in for Lido there: a request is ready after five minutes, by itself.
  'base-sepolia': '0xf2dD56972BbEf78701CF12fF7eFF5Ed7C06823c8',
};

const ADAPTER_QUEUE_ABI = parseAbi(['function unstETH() view returns (address)']);

const VAULT_WITHDRAWALS_ABI = parseAbi([
  'function getPendingWithdrawalIds(address protocol) view returns (uint256[])',
  'function claimWithdrawal(address protocol, uint256 id)',
  'function claimWithdrawals(address protocol, uint256[] ids)',
]);

const UNSTETH_ABI = parseAbi([
  'function getWithdrawalStatus(uint256[] requestIds) view returns ((uint256 amountOfStETH, uint256 amountOfShares, address owner, uint256 timestamp, bool isFinalized, bool isClaimed)[] statuses)',
]);

export type LidoUnstake = {
  /** ETH still waiting in the queue, not yet finalized. */
  unstaking: bigint;
  /** ETH finalized and waiting to be claimed. */
  claimable: bigint;
  /** The finalized, unclaimed request ids — what a claim takes. */
  claimableIds: bigint[];
  /** The ids still in the queue, which {fetchLidoEta} estimates. */
  pendingIds: bigint[];
  /** When the queue already knows its own timing (Tron's unlocks), so no estimate is fetched. */
  eta?: {start: number; end: number} | null;
};

export const NO_UNSTAKE: LidoUnstake = {unstaking: 0n, claimable: 0n, claimableIds: [], pendingIds: []};

/**
 * The staking adapter on this network whose withdrawals QUEUE and then have to be claimed: Lido on
 * Ethereum, TRON Stake on Tron. Its queue pays back the chain's wrapped coin (WETH, WTRX), in that
 * coin's decimals — what {queueUnits} and {queueSymbol} give the screens.
 */
export function queuedStakeAdapter(network: Network): {protocol: Address; name: string} | null {
  const name = isTronNetwork(network) ? TRON_STAKE : 'Lido';
  const protocol = adapterByName(network, name);
  return protocol ? {protocol, name} : null;
}

/** Is this registry name one whose withdrawals queue? */
export const isQueuedStake = (name: string) => name === 'Lido' || name === TRON_STAKE;

/** The decimals the queue's amounts are in: the native coin's (ETH 18, TRX 6). */
export const queueUnits = (network: Network) => NATIVE[network].decimals;

/** What the queue's amounts are called: the native coin (ETH, TRX). */
export const queueSymbol = (network: Network) => NATIVE[network].symbol;

/** The vault's open requests with one Lido adapter, split into still-queued and claimable. */
export async function getLidoUnstake(vault: Address, protocol: Address, network: Network): Promise<LidoUnstake> {
  // A wallet's own queue (core/account-mode): Lido's requests in its name, or Tron's unstakes.
  const {isWalletAddress} = require('@/core/account-mode') as typeof import('@/core/account-mode');
  if (isWalletAddress(vault)) return (require('@/wallet/earn') as typeof import('@/wallet/earn')).walletUnstake(vault, protocol, network);
  if (isTronNetwork(network)) return getTronUnstake(vault, protocol, network);
  if (!UNSTETH_ADDRESS[network]) return NO_UNSTAKE;
  const client = publicClientFor(network);
  const unsteth = await client
    .readContract({address: protocol, abi: ADAPTER_QUEUE_ABI, functionName: 'unstETH'})
    .catch(() => UNSTETH_ADDRESS[network]!);
  const ids = await client.readContract({
    address: vault,
    abi: VAULT_WITHDRAWALS_ABI,
    functionName: 'getPendingWithdrawalIds',
    args: [protocol],
  }).catch((e) => {
    // No contract there: a smart account not activated on this network yet has nothing queued.
    if (e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionZeroDataError)) return [] as const;
    throw e;
  });
  if (ids.length === 0) return NO_UNSTAKE;
  const statuses = await client.readContract({
    address: unsteth,
    abi: UNSTETH_ABI,
    functionName: 'getWithdrawalStatus',
    args: [ids],
  });
  const out: LidoUnstake = {unstaking: 0n, claimable: 0n, claimableIds: [], pendingIds: []};
  statuses.forEach((s, i) => {
    if (s.isClaimed) return;
    if (s.isFinalized) {
      out.claimable += s.amountOfStETH;
      out.claimableIds.push(ids[i]);
    } else {
      out.unstaking += s.amountOfStETH;
      out.pendingIds.push(ids[i]);
    }
  });
  return out;
}

/** Claim finalized requests back into the vault as WETH — the scalar entry point for the usual one. */
export async function claimLido(o: VaultWriteBase & {protocol: Address; ids: bigint[]}): Promise<Hex> {
  const {hash} = await relayVaultWrite({
    account: o.account,
    vault: o.vault,
    network: o.network,
    abi: VAULT_WITHDRAWALS_ABI,
    ...(o.ids.length === 1
      ? {functionName: 'claimWithdrawal', args: [o.protocol, o.ids[0]]}
      : {functionName: 'claimWithdrawals', args: [o.protocol, o.ids]}),
    stableCoin: o.stableCoin,
  });
  return hash;
}

/** Lido's own estimate of when queued requests finalize. Mainnet only: it covers no testnet we use. */
const WQ_API: Partial<Record<Network, string>> = {mainnet: 'https://wq-api.lido.fi'};

/**
 * When the queued requests are expected to be claimable: from the earliest request to the LATEST
 * estimated finalization, in unix seconds — the wait for all of it. Null where there is no estimate
 * (another chain, the API down, nothing calculated yet), and the caller shows the amount alone.
 *
 * An estimate, recalculated by Lido as the queue and validator exits move: it is shown as "~2 days",
 * never as a countdown to the second.
 */
export async function fetchLidoEta(network: Network, ids: bigint[]): Promise<{start: number; end: number} | null> {
  const base = WQ_API[network];
  if (!base || ids.length === 0) return null;
  const q = ids.map((id) => `ids=${id}`).join('&');
  const res = await fetch(`${base}/v2/request-time?${q}`);
  if (!res.ok) return null;
  const rows = (await res.json()) as {requestInfo?: {requestedAt?: string; finalizationAt?: string}}[];
  let start = Infinity;
  let end = 0;
  for (const r of rows) {
    const at = Date.parse(r.requestInfo?.requestedAt ?? '');
    const fin = Date.parse(r.requestInfo?.finalizationAt ?? '');
    if (Number.isFinite(at)) start = Math.min(start, at / 1000);
    if (Number.isFinite(fin)) end = Math.max(end, fin / 1000);
  }
  return Number.isFinite(start) && end > start ? {start, end} : null;
}

/**
 * How long a withdrawal requested NOW is expected to wait before it can be claimed, in seconds:
 * Lido's own estimate for a new request (`/v2/request-time/calculate`), which moves with the queue
 * and validator exits. Null where Lido gives none (another chain, the API down).
 */
export async function fetchLidoWait(network: Network): Promise<number | null> {
  const base = WQ_API[network];
  if (!base) return null;
  const res = await fetch(`${base}/v2/request-time/calculate`);
  if (!res.ok) return null;
  const body = (await res.json()) as {requestInfo?: {finalizationIn?: number}};
  const ms = body.requestInfo?.finalizationIn;
  return typeof ms === 'number' && ms > 0 ? ms / 1000 : null;
}
