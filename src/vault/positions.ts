/**
 * Vault positions (staking + lending) — served by the SAME backend cache the web uses
 * (`/api/ethereum/vaults/{vault}/positions`), not per-pair eth_calls. The server reads the chain,
 * caches, and revalidates; the client just formats.
 */
import {erc20Abi, formatUnits, parseAbi, parseUnits, zeroAddress, type Address} from 'viem';
import {apiFetch, apiUrl, isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {ASSETS, assetMeta, hasRetired, RECEIPT_TOKENS} from '@/core/assets';
import {adapterByName, protocolMeta, type ProtocolCategory} from '@/core/protocols';
import {fetchYielding} from './yielding';

export type PositionKind = 'staked' | 'supplied';

export type Position = {
  protocol: Address;
  protocolName: string;
  category: ProtocolCategory;
  asset: Address;
  symbol: string;
  decimals: number;
  kind: PositionKind;
  raw: bigint;
  formatted: string;
  /**
   * stETH the vault holds without a Lido clone of its own - sent to it, never staked here. It is
   * the vault's ETH at Lido all the same, but nothing can withdraw it until a first deposit to Lido
   * creates the clone (the vault withdraws only through an existing one). That deposit books it at
   * its value with nothing owed: Bitty's earn fee is only ever on what it earns from then on.
   */
  noClone?: boolean;
};

/** The positions endpoint's own ceiling. Generous on purpose; it is there to catch a hang. */
const SLOW_READ_MS = 60_000;

type PositionJson = {
  protocol: string;
  asset: string;
  kind: string;
  balance: string;
};

/**
 * Fetch the vault's staked + supplied positions. Returns only non-zero rows. `fresh` forces a chain
 * re-read on the server (use right after a stake/withdraw tx); the default is happy with the cache.
 */
export async function fetchPositions(
  vault: Address,
  network: Network,
  fresh = false,
): Promise<Position[]> {
  const res = await apiFetch(
    apiUrl(
      // `apiUrl` adds the deployment's `version`.
      `/api/ethereum/vaults/${vault}/positions${fresh ? '?fresh=1' : ''}`,
      network,
    ),
    undefined,
    // The slowest read in the app, and knowingly so: see the note above about `fresh`. On mainnet
    // the server walks every registered asset against every adapter, which on a cold cache takes
    // longer than any other endpoint here.
    SLOW_READ_MS,
  );
  if (!res.ok) throw new Error(`positions ${res.status}`);
  const data = (await res.json()) as {positions?: PositionJson[]};

  return positionsFrom(data.positions ?? [], network);
}

/** The server's rows as positions, the empty ones left out. */
export function positionsFrom(rows: PositionJson[], network: Network): Position[] {
  return rows
    .filter((p) => p.kind === 'staked' || p.kind === 'supplied')
    .map((p): Position => {
      const asset = assetMeta(network, p.asset);
      const proto = protocolMeta(network, p.protocol);
      const raw = BigInt(p.balance);
      return {
        protocol: p.protocol as Address,
        protocolName: proto.name,
        category: proto.category,
        asset: p.asset as Address,
        symbol: asset.symbol,
        decimals: asset.decimals,
        kind: p.kind as PositionKind,
        raw,
        formatted: formatUnits(raw, asset.decimals),
      };
    })
    .filter((p) => p.raw > 0n);
}

const GET_CLONE_ABI = parseAbi(['function getClone(address protocol) view returns (address)']);
const SKY_ABI = parseAbi(['function usdc() view returns (address)']);

/** Whether the vault's own Sky, if it has used one, takes and pays back `usdc`. Throws when not read. */
async function paysBackIn(vault: Address, protocol: Address, usdc: Address, network: Network): Promise<boolean> {
  const client = publicClientFor(network);
  const clone = await client.readContract({address: vault, abi: GET_CLONE_ABI, functionName: 'getClone', args: [protocol]});
  if (clone === zeroAddress) return true;
  return (await client.readContract({address: clone, abi: SKY_ABI, functionName: 'usdc'})).toLowerCase() === usdc.toLowerCase();
}

/**
 * The vault's Sky savings position, read from the chain rather than the server's cache.
 *
 * A Sky deposit leaves the vault holding sUSDS, and the adapter reports it as a USDC balance — but
 * only through the vault's own `getBalances`, which the indexer has to have run and cached. Until it
 * does (a fresh vault, a chain the indexer is behind on, a failed refresh), the Earn and Overview
 * rows read 0 while the balance is plainly there. This reads the sUSDS balance directly, the same
 * number the Trade screen already trusts for "yielding USDC", and it is used only when the cache has
 * nothing for (Sky, USDC).
 */
export async function fetchSkyPosition(vault: Address, network: Network): Promise<Position | null> {
  const protocol = adapterByName(network, 'Sky');
  const usdc = ASSETS[network].find((a) => a.symbol === 'USDC');
  if (!protocol || !usdc) return null;
  const y = await fetchYielding(vault, network);
  if (!y || !(y.usdc > 0)) return null;
  // Saved from the testnets' earlier USDC, and paid back in it: not the USDC the app shows.
  if (hasRetired(network, 'USDC') && !(await paysBackIn(vault, protocol, usdc.address, network))) return null;
  const raw = parseUnits(y.usdc.toFixed(usdc.decimals) as `${number}`, usdc.decimals);
  if (raw <= 0n) return null;
  return {
    protocol,
    protocolName: 'Sky',
    category: 'staking',
    asset: usdc.address,
    symbol: usdc.symbol,
    decimals: usdc.decimals,
    kind: 'staked',
    raw,
    formatted: formatUnits(raw, usdc.decimals),
  };
}


/**
 * stETH the vault holds with no Lido clone (see {Position.noClone}), as its Lido position: the
 * server's positions come only through a clone, so this one would otherwise be missing - received
 * stETH showed nowhere at all, neither as staking nor as a coin. Null when there is none, and
 * `undefined` when the read failed. With a clone the server reports the position as usual.
 */
export async function fetchHeldStethPosition(vault: Address, network: Network): Promise<Position | null | undefined> {
  if (isTronNetwork(network)) return null;
  const protocol = adapterByName(network, 'Lido');
  const steth = Object.entries(RECEIPT_TOKENS[network] ?? {}).find(([, t]) => t.symbol === 'stETH')?.[0] as Address | undefined;
  const weth = ASSETS[network].find((a) => a.symbol === 'WETH');
  if (!protocol || !steth || !weth) return null;
  try {
    const client = publicClientFor(network);
    const [clone, raw] = await Promise.all([
      client.readContract({address: vault, abi: GET_CLONE_ABI, functionName: 'getClone', args: [protocol]}),
      client.readContract({address: steth, abi: erc20Abi, functionName: 'balanceOf', args: [vault]}),
    ]);
    return clone === zeroAddress ? looseStethPosition(raw, network) : null;
  } catch {
    return undefined;
  }
}

/** That stETH, once read, as its Lido position. */
export function looseStethPosition(raw: bigint, network: Network): Position | null {
  const protocol = adapterByName(network, 'Lido');
  const weth = ASSETS[network].find((a) => a.symbol === 'WETH');
  if (!protocol || !weth || raw === 0n) return null;
  return {
      protocol,
      protocolName: 'Lido',
      category: 'staking',
      asset: weth.address,
      symbol: weth.symbol,
      decimals: 18,
      kind: 'staked',
      raw,
      formatted: formatUnits(raw, 18),
      noClone: true,
    };
}
