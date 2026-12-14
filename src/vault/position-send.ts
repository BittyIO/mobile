/**
 * Sending Lido's stETH itself to a payee, with Bitty's earn fee paid first.
 *
 * Only Lido: its withdrawal is a queue and a claim days later, so the Send card's usual way out of a
 * position — withdraw and pay in one go — does not exist for it, and the stETH itself is what can be
 * sent now. Aave and Sky pay out at once, so their lines withdraw through the clone (which pays the
 * fee) and send the underlying; their aTokens and sUSDS are not offered here.
 *
 * The fee lives in the vault's adapter clone, which keeps per-asset books of what the vault put in.
 * It is charged when the vault withdraws THROUGH the clone. A receipt token sent straight out of the
 * vault never passes the clone: the clone later sees the position below its principal, takes that
 * for a loss, and the fee on everything earned so far is gone. Holding the fee's worth back in the
 * vault does not help either - that remainder becomes the new principal, owing nothing.
 *
 * So the fee is collected before the send, by the clone's `collectYieldFee(asset)`: it moves exactly
 * the fee owed, in the receipt token, to Bitty's fee collector and clears the books. It is open to
 * anyone, since nothing about it is the caller's to choose, and Bitty's relayer sends it (see the
 * server's /api/vaults/collect-yield-fee). It cannot ride in the same relayed transaction as the
 * send: the forwarder runs a batch only when every call goes to the one vault it bills.
 *
 * This is the app's own rule. The vault itself does not require it, so a send made outside the app
 * still skips the fee.
 */
import {erc20Abi, formatUnits, parseAbi, zeroAddress, type Address} from 'viem';
import {apiUrl, isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {RECEIPT_TOKENS} from '@/core/assets';
import type {Position} from './positions';

const CLONE_ABI = parseAbi([
  'function receiptTokenOf(address asset) view returns (address)',
  'function feeOwed(address asset) view returns (uint256)',
  'function getBalance(address asset) view returns (uint256)',
]);
const VAULT_ABI = parseAbi(['function getClone(address protocol) view returns (address)']);

/**
 * stETH moves in shares, so a transfer can land a wei or two short of what was asked, and the
 * collection rounds the same way. A Max this far under the balance still goes through.
 */
const DUST = 2n;

export type PositionToken = {
  /** stETH. Lines on the Send card carry its address as their `sym`, as a pasted token does. */
  address: Address;
  symbol: string;
  decimals: number;
  /** What can be sent, in the token's units: the vault's balance less the fee, formatted. */
  balance: string;
  /** The fee that goes to Bitty first, in the token's units, formatted; '0' when none is owed. */
  fee: string;
  /** The adapter and asset the position belongs to, which the collection names. */
  protocol: Address;
  asset: Address;
  /**
   * The fee cannot be collected: the vault approves its clone for the receipt token only at its first
   * withdrawal, so a position that has only ever been deposited to makes `collectYieldFee` revert.
   * Such a token is listed but not choosable; a withdrawal from the position is the way out.
   */
  blocked: boolean;
};

/**
 * The stETH the vault holds in its Lido position, what of it can be sent, and the fee owed first.
 * A position whose clone or token cannot be read is left out.
 */
export async function fetchPositionTokens(vault: Address, network: Network, all: Position[]): Promise<PositionToken[]> {
  // Tron Stake is queued too, but it has no earn fee and no receipt token to send.
  const lido = all.filter((p) => p.protocolName === 'Lido');
  if (isTronNetwork(network) || lido.length === 0) return [];
  const client = publicClientFor(network);
  // stETH the vault holds with no clone (sent to it): no books, so no fee is owed on it, and it is
  // sent as it is. See Position.noClone.
  const bare: PositionToken[] = lido
    .filter((p) => p.noClone)
    .flatMap((p) => {
      const token = Object.entries(RECEIPT_TOKENS[network] ?? {}).find(([, t]) => t.symbol === 'stETH')?.[0] as Address | undefined;
      return token ? [{address: token, symbol: 'stETH', decimals: 18, balance: formatUnits(p.raw, 18), fee: '0', protocol: p.protocol, asset: p.asset, blocked: false}] : [];
    });
  const positions = lido.filter((p) => !p.noClone);
  if (positions.length === 0) return bare;
  const clones = await client.multicall({
    allowFailure: true,
    contracts: positions.map((p) => ({address: vault, abi: VAULT_ABI, functionName: 'getClone' as const, args: [p.protocol] as const})),
  });
  const held = positions
    .map((p, i) => {
      const c = clones[i];
      const clone = c.status === 'success' ? (c.result as Address) : zeroAddress;
      return {p, clone};
    })
    .filter((x) => x.clone !== zeroAddress);
  if (held.length === 0) return bare;

  const reads = await client.multicall({
    allowFailure: true,
    contracts: held.flatMap(({p, clone}) => [
      {address: clone, abi: CLONE_ABI, functionName: 'receiptTokenOf' as const, args: [p.asset] as const},
      {address: clone, abi: CLONE_ABI, functionName: 'feeOwed' as const, args: [p.asset] as const},
      {address: clone, abi: CLONE_ABI, functionName: 'getBalance' as const, args: [p.asset] as const},
    ]),
  });
  const found = held
    .map(({p, clone}, i) => {
      const [tok, owed, net] = reads.slice(i * 3, i * 3 + 3);
      if (tok.status !== 'success' || !tok.result || tok.result === zeroAddress) return null;
      return {
        p,
        clone,
        token: tok.result as Address,
        // A clone from before the fee answers neither: it charges nothing.
        owed: owed.status === 'success' ? (owed.result as bigint) : 0n,
        net: net.status === 'success' ? (net.result as bigint) : null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x != null);
  if (found.length === 0) return bare;

  const tokenReads = await client.multicall({
    allowFailure: true,
    contracts: found.flatMap(({clone, token}) => [
      {address: token, abi: erc20Abi, functionName: 'balanceOf' as const, args: [vault] as const},
      {address: token, abi: erc20Abi, functionName: 'decimals' as const},
      {address: token, abi: erc20Abi, functionName: 'symbol' as const},
      {address: token, abi: erc20Abi, functionName: 'allowance' as const, args: [vault, clone] as const},
    ]),
  });
  const out: PositionToken[] = [...bare];
  found.forEach(({p, token, owed, net}, i) => {
    const [bal, dec, sym, allow] = tokenReads.slice(i * 4, i * 4 + 4);
    if (bal.status !== 'success' || dec.status !== 'success') return;
    const balance = bal.result as bigint;
    if (balance === 0n) return;
    const decimals = Number(dec.result);
    // The fee in the receipt token, as `collectYieldFee` works it out: the balance times owed over
    // the position's value before the fee (rounded down, as there).
    const gross = net == null ? 0n : net + owed;
    const fee = owed > 0n && gross > 0n ? (balance * owed) / gross : 0n;
    const left = balance - fee - (fee > 0n ? DUST : 0n);
    const allowance = allow.status === 'success' ? (allow.result as bigint) : 0n;
    out.push({
      address: token,
      symbol: sym.status === 'success' ? String(sym.result) : p.symbol,
      decimals,
      balance: formatUnits(left > 0n ? left : 0n, decimals),
      fee: formatUnits(fee, decimals),
      protocol: p.protocol,
      asset: p.asset,
      blocked: fee > 0n && allowance < fee,
    });
  });
  return out;
}

export class FeeCollectionFailed extends Error {
  constructor(public reason: string) {
    super(`fee-collection-failed: ${reason}`);
  }
}

/**
 * Have Bitty's relayer collect the fee a position owes, and wait for it to land. Resolves once
 * nothing is owed - also when nothing was owed to begin with. Throws {FeeCollectionFailed} when the
 * fee is still owed, so the send never goes out ahead of it.
 */
export async function collectFeeFirst(network: Network, vault: Address, token: PositionToken): Promise<void> {
  if (Number(token.fee) === 0) return;
  let body: {ok?: boolean; reason?: string} = {};
  try {
    const res = await fetch(apiUrl('/api/vaults/collect-yield-fee', network), {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({vault, protocol: token.protocol, asset: token.asset}),
    });
    body = await res.json().catch(() => ({}));
  } catch (e) {
    throw new FeeCollectionFailed(String((e as Error)?.message ?? e));
  }
  if (!body.ok) throw new FeeCollectionFailed(body.reason ?? 'refused');
}
