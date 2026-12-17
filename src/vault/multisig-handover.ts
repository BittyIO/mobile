/**
 * Make a smart wallet one key owns a multisig's: the key and the other owners named here form a new
 * Safe (1.4.1, any threshold among them), and the wallet is handed to it.
 *
 * 1. One relayed wallet call, signed by the key that owns it now: `transferOwnership(safe)` — queued
 *    behind the wallet's timelock, like any handover — and `send(relayer, coin, fee)`, the Safe's
 *    deployment paid from the wallet. Then the server deploys the Safe, once it has seen that call
 *    paid for exactly this Safe (web api/safe/handoverDeploy). The key needs no ETH.
 * 2. When the timelock has run, the Safe accepts the wallet: a relayed `acceptOwnership` the Safe
 *    signs. With a threshold above one it is filed, and the other owners sign it in Bitty (Add a
 *    multisig wallet, then its pending signatures); then any owner finishes it.
 *
 * What is under way is kept on the phone per wallet and network, so the page can pick it up again
 * (a deployment that did not go through, a filed acceptance). The chain stays the judge of each step.
 */
import {MMKV} from 'react-native-mmkv';
import {getAddress, type Address, type Hex, type LocalAccount} from 'viem';
import {apiUrl, publicClientFor, type Network} from '@/core/chain';
import {VAULT_OWNERSHIP_ABI, VAULT_PAYMENTS_ABI} from '@/core/abi';
import type {Signer} from '@/wallet/signer';
import {planNewSafe, type NewSafe} from './safe-create';
import {relayVaultMulticall, relayVaultWrite} from './relay';
import {safeSigner} from './safe';
import {readSafeState} from './safe-owners';

const store = new MMKV({id: 'multisig-handover'});

/** A handover started on this phone: the Safe, how to deploy it, and what has happened so far. */
export type Handover = {
  safe: Address;
  owners: Address[];
  threshold: number;
  factory: Address;
  data: Hex;
  /** The wallet call that queued the handover and paid for the deployment. */
  payment?: Hex;
  /** The Safe's acceptance, filed for the other owners to sign. */
  acceptMessage?: Hex;
  /** Submitted acceptance transaction; kept until its receipt and the new owner are confirmed. */
  acceptTx?: Hex;
};

const keyOf = (network: Network, vault: Address) => `${network}:${vault.toLowerCase()}`;

export function savedHandover(network: Network, vault: Address): Handover | null {
  try {
    const raw = store.getString(keyOf(network, vault));
    return raw ? (JSON.parse(raw) as Handover) : null;
  } catch {
    return null;
  }
}

export function saveHandover(network: Network, vault: Address, h: Handover | null) {
  if (h) store.set(keyOf(network, vault), JSON.stringify(h));
  else store.delete(keyOf(network, vault));
}

export class HandoverError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

async function api<T>(network: Network, path: string, body?: unknown): Promise<T> {
  const res = await fetch(apiUrl(path, network), {
    method: body === undefined ? 'GET' : 'POST',
    headers: {'Content-Type': 'application/json'},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as ({ok?: boolean; reason?: string; error?: string} & T) | null;
  if (!res.ok || !json?.ok) throw new HandoverError(json?.reason ?? json?.error ?? `HTTP ${res.status}`);
  return json;
}

export type HandoverPlan = {safe: NewSafe; owners: Address[]; threshold: number; relayer: Address; coin: Address; decimals: number; fee: bigint};

/**
 * The Safe of `me` and `others` needing `threshold` of them, and what deploying it costs in `coin`
 * (one of the wallet's dollar coins). The address is worked out here and must be the server's.
 */
export async function planHandover(o: {network: Network; me: Address; others: Address[]; threshold: number; coin: Address}): Promise<HandoverPlan> {
  const owners = [o.me, ...o.others].map((a) => getAddress(a));
  const safe = await planNewSafe({network: o.network, owners, threshold: o.threshold});
  const {quote} = await api<{quote: {safe: string; relayer: string; coin: string; decimals: number; fee: string}}>(
    o.network,
    `/api/safe/handover-deploy/quote?factory=${safe.factory}&data=${safe.data}&coin=${o.coin}`,
  );
  if (quote.safe.toLowerCase() !== safe.address.toLowerCase()) throw new HandoverError('safe-mismatch');
  return {safe, owners, threshold: o.threshold, relayer: getAddress(quote.relayer), coin: getAddress(quote.coin), decimals: Number(quote.decimals), fee: BigInt(quote.fee)};
}

/** Ask the server to deploy the Safe the payment paid for (nothing, if it is there already). */
export async function deployHandoverSafe(network: Network, vault: Address, h: Handover): Promise<void> {
  if (!h.payment) throw new HandoverError('not-paid');
  await api(network, '/api/safe/handover-deploy', {factory: h.factory, data: h.data, payment: h.payment});
  saveHandover(network, vault, h);
}

/**
 * Step 1: queue the handover to the new Safe and pay for its deployment, in one relayed wallet call
 * signed by the key that owns the wallet; then have the Safe deployed. The call's hash.
 */
export async function startHandover(b: {account: Signer; vault: Address; network: Network; stableCoin: Address}, plan: HandoverPlan): Promise<Hex> {
  const {hash} = await relayVaultMulticall({
    account: b.account,
    vault: b.vault,
    network: b.network,
    stableCoin: plan.coin,
    // The handover IS this write: on one-time keys it must not also hand the wallet to the next key.
    noRotate: true,
    calls: [
      {abi: VAULT_OWNERSHIP_ABI, functionName: 'transferOwnership', args: [plan.safe.address]},
      {abi: VAULT_PAYMENTS_ABI, functionName: 'send', args: [plan.relayer, plan.coin, plan.fee, [], []]},
    ],
  });
  const h: Handover = {safe: plan.safe.address, owners: plan.owners, threshold: plan.threshold, factory: plan.safe.factory, data: plan.safe.data, payment: hash};
  saveHandover(b.network, b.vault, h);
  await publicClientFor(b.network).waitForTransactionReceipt({hash});
  // The handover is queued and paid: a failed deployment is retried from the page.
  await deployHandoverSafe(b.network, b.vault, h).catch(() => undefined);
  return hash;
}

/** Whether the Safe is on this network yet. */
export async function safeDeployed(network: Network, safe: Address): Promise<boolean> {
  const code = await publicClientFor(network).getCode({address: safe}).catch(() => undefined);
  return !!code && code !== '0x';
}

/**
 * Step 2: the Safe accepts the wallet, signed by this phone's owner key (`device`). Done at once
 * with a threshold of one; above, it is filed for the other owners ({@link SafeSignaturePending}).
 */
export async function acceptAsMultisig(o: {device: LocalAccount; vault: Address; network: Network; safe: Address; stableCoin: Address}): Promise<Hex> {
  const {threshold} = await readSafeState(o.network, o.safe);
  const {hash} = await relayVaultWrite({
    account: safeSigner({device: o.device, safe: o.safe, network: o.network, threshold}),
    vault: o.vault,
    network: o.network,
    stableCoin: o.stableCoin,
    abi: VAULT_OWNERSHIP_ABI,
    functionName: 'acceptOwnership',
    args: [],
  });
  return hash;
}

/** The fee as dollars, for the confirm. */
export const feeUsd = (fee: bigint, decimals: number) => Number(fee) / 10 ** decimals;
