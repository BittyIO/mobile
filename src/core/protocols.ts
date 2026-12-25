import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {shortAddress} from '@/core/format';
import {currentGuardProtocols} from '@/core/guard-catalog';

/**
 * Guard categories, as the app names them. `amm` is the market-trade adapter (guard category 3),
 * which swaps through the Universal Router. `bridge` is guard category 5, the Across adapter.
 */
export type ProtocolCategory = 'staking' | 'lending' | 'amm' | 'intent' | 'bridge' | 'unknown';

/**
 * The bridge adapter's name, whichever build the guard runs. The server's catalog has lagged the
 * bridge's upgrades (and names none on Ethereum), so a bridge the guard lists is named here rather
 * than shown as a bare address.
 */
export const BRIDGE_NAME = 'Across';

type ProtocolInfo = {name: string; category: ProtocolCategory};

/**
 * Display names for the known protocol adapters, keyed by lowercased address, mirroring the guard
 * catalog / web config `protocols`. Both adapter versions of one provider (e.g. Uniswap 1.0.0 & 1.0.1)
 * map to the same name. Unknown addresses fall back to a shortened address (see {@link protocolMeta}).
 * A real build resolves these from the on-chain guard catalog; vendored here until `packages/core`.
 *
 * Only what the guard (0x0000…9554) lists: an adapter it does not know would be handed to a vault
 * that cannot use it. Read through {table}, never directly.
 */
const PROTOCOLS: Record<Network, Record<string, ProtocolInfo>> = {
  // Every EVM table read off its guard 2026-11-29 (getProtocols() + protocolCategory()): Aave, Lido
  // and Sky at 1.2.0, Uniswap Universal 1.0.1, CoW Swap 1.0.4. The builds they replaced are in
  // {RETIRED}. The catalog API wins once it answers; this is the first frame and offline — without
  // it Earn has no adapter to name and shows nothing.
  mainnet: {
    '0x92c6427777e2d9f88683cd1dba5d24cb27ae6f45': {name: 'Aave V3', category: 'lending'},
    '0xc4ce2c196134f4338a0eef03c5a83db2d4f5de5c': {name: 'Uniswap Universal', category: 'amm'},
    '0x338852f54c10f487ee44f6f6169d3a4377c12c71': {name: 'CoW Swap', category: 'intent'},
    '0x20bb731961916bae16834d3e5d048fb74593c56b': {name: 'Lido', category: 'staking'},
    '0x86cba12b7ddbb642f7ab4634297ccf77f2ae2d98': {name: 'Sky', category: 'staking'},
  },
  base: {
    '0x78b661c09172a5ad1b2bef7fc2d23539dfe3a957': {name: 'Sky', category: 'staking'},
    '0x687a7781a18bde1eed114b323fb3be15b4ec35d8': {name: 'Aave V3', category: 'lending'},
    '0x1465dee2a0aa8e78d56a52ab2ba1d012a749b98e': {name: 'Uniswap Universal', category: 'amm'},
    '0xf3bf9068551c858a5d035c771ddf9dc439eece7c': {name: 'CoW Swap', category: 'intent'},
  },
  // CoW Swap 1.0.4, registered on the guard 2026-12-02 once CoW launched here; it replaced the
  // retired UniswapX adapter (see {RETIRED}).
  robinhood: {
    '0xc1608cfc8c272c693f8b0a65cfe16597b9e281ae': {name: 'Uniswap Universal', category: 'amm'},
    '0xc951faf1c92fe86412d17c74ef79449e9033ff52': {name: 'CoW Swap', category: 'intent'},
  },
  arbitrum: {
    '0xcb99a1b592dbdc1ba7f8cc31ae15dcc420f7ae52': {name: 'Sky', category: 'staking'},
    '0x942c4b8dc8b43fabd2d7d7a90b3fefc003cd9e81': {name: 'Aave V3', category: 'lending'},
    '0x74dfda5faaedbcfbc9626035b6a11e5843644984': {name: 'Uniswap Universal', category: 'amm'},
    '0xa95ba81861659f6a2f0a748e27f835587e11779c': {name: 'CoW Swap', category: 'intent'},
  },
  // PancakeSwap is the Uniswap trade adapter pointed at PancakeSwap's Universal Router; its routes
  // come from the server, like Uniswap's elsewhere.
  bsc: {
    '0x0fec90c103d43bfb43f65494766f53782f8e05ba': {name: 'Aave V3', category: 'lending'},
    '0x5eda2893c932074bdc2e05b96c81f0bfcb1209c7': {name: 'PancakeSwap', category: 'amm'},
    '0x1e99b0f8f4c99070e9bee6a160a80a02b74207d6': {name: 'CoW Swap', category: 'intent'},
  },
  // Sepolia's guard lists more than one build of each; the newest first, since {adapterByName}
  // takes the first. Aave, Lido and Sky 1.2.0 (registered 2026-12-01) run on Bitty's own Sepolia
  // deployments of the real protocols, because Sepolia's public Aave is capped, its Lido queue is
  // paused, and it has no Sky. The older Aave and Lido builds still point at those public ones.
  sepolia: {
    // On our own CoW Swap (2026-12-25): the same address on both testnets.
    '0x3cc4c5d9cbc0ed00180a23d32243018218fffc5a': {name: 'CoW Swap', category: 'intent'},
    // Sky for Bitty's own test coins (2026-12-25).
    '0x4e1ee03b8e505203d7c7e9009c4f4cb8fc92e217': {name: 'Sky', category: 'staking'},
    // 1.3.0 builds (2026-12-02): premium vaults pay the premium yield fee.
    '0x97d2181b49231ceb627d0bb732d1a1710c819e58': {name: 'Aave V3', category: 'lending'},
    '0x4fbb20c9e7a2ea514c215e504d261dcd2ef1c123': {name: 'Lido', category: 'staking'},
    '0x4156e9c69908dbbc12d13b0dd933adfe97cb11d4': {name: 'Sky', category: 'staking'},
    '0xe812d49872b7f800339e16ef5a95f9f5bf280a27': {name: 'Aave V3', category: 'lending'},
    // Lido 1.2.1 (2026-12-01): 1.2.0 withdrawals reverted on a vault first staked through the public Lido.
    '0x0d694583dab8e1f02bb1db57e4cc20b0be6d4bf5': {name: 'Lido', category: 'staking'},
    '0x8049e8080e137f0697cd0ccec4317b8d847d9862': {name: 'Lido', category: 'staking'},
    '0x5be4078b85261e4fe92f6f85ce927d5b4ff70551': {name: 'Sky', category: 'staking'},
    '0x32c4be8cda01b3ef8beab19d3911fd4de9f2ca43': {name: 'Aave V3', category: 'lending'},
    '0xb8233e2dd0d12d96f45e571a12e84efd0a1fe39c': {name: 'Aave V3', category: 'lending'},
    '0x3f718cb3b4d37e27355bed1c413f7fc88f8d6521': {name: 'Lido', category: 'staking'},
    '0x1966726776f7bba9f64e070d0d6a9271ed31b2aa': {name: 'Lido', category: 'staking'},
    '0x22051d336a86abba571c73077658f4bfe6b7c2b5': {name: 'Uniswap Universal', category: 'amm'},
    '0x67bd4c240d513e7eb35bf8d871cbed314856b125': {name: 'Uniswap Universal', category: 'amm'},
    '0x64aa64082e12b3023520320e0322832e14d97094': {name: 'CoW Swap', category: 'intent'},
    '0x236b4b260bd29dca1df29360fa09c084e37fb100': {name: 'CoW Swap', category: 'intent'},
  },
  // A bridge is not an Earn or Trade protocol: vault/bridge reads it off the guard by its category (5).
  'base-sepolia': {
    '0xae107e1925070a4fc8c4d313bc91dcc711ccc876': {name: 'Sky', category: 'staking'},
    // A stand-in: Base itself has no Lido (contracts testnet-protocols/lido-base).
    '0x299ce2625caa057ba344c4ec6191742ed0f77ec5': {name: 'Lido', category: 'staking'},
    '0x5180a4178785f56c860d96d6ef45a791ef981592': {name: 'Aave V3', category: 'lending'},
    '0x3cc4c5d9cbc0ed00180a23d32243018218fffc5a': {name: 'CoW Swap', category: 'intent'},
  },
  // Registered on the mainnet guard 2026-11-22 (protocol-store deployments/tron-mainnet.json):
  // TRON Stake TJWkVM2NkoQcZWWKSpeWGqhmZedyrYRDWc, SunSwap TRQyZqQyutRnUkuHdsVM5NtS446EqBcPsu.
  tron: {
    '0x5db82f8a11498f377bf1ada82d6fae50558c7f43': {name: 'TRON Stake', category: 'staking'},
    '0xa9697ca46dbbeb49bc854c938cc886b5b878f5a4': {name: 'SunSwap', category: 'amm'},
  },
  // Registered on the Nile guard 2026-11-12 (protocol-store deployments/tron-nile.json). TRON Stake
  // freezes WTRX for energy delegated to the owner; SunSwap is the Uniswap trade adapter pointed at
  // SunSwap's Universal Router, its routes from the server like Uniswap's elsewhere.
  'tron-nile': {
    '0xdcc359a255b04b1cb115fdc4dd3c273926407905': {name: 'TRON Stake', category: 'staking'},
    '0x7f96acb3d964e505f77e3b3121f15f502f3a3217': {name: 'SunSwap', category: 'amm'},
  },
};

/**
 * Adapters the guard has retired, kept only to NAME them: a past order, approval or cancel in the
 * history, and an order still open on a vault that cloned one. They are not in {table}, so nothing
 * lists, routes or clones them.
 */
const RETIRED: Partial<Record<Network, Record<string, ProtocolInfo>>> = {
  // UniswapX: deprecated on the Robinhood guard with vault 1.0.6, which takes no UniswapX order.
  robinhood: {
    '0x2db440cf6215d68d44736a287b253f4461399aa0': {name: 'UniswapX', category: 'intent'},
  },
  // Aave, Lido and Sky 1.0.0: deprecated 2026-11-16 by the 1.1.0 yield-fee builds. A vault's clone of
  // one is upgraded in place, so its history still names these.
  mainnet: {
    '0xbb51e4d055f213d0e38a103b9ba5943de2e83287': {name: 'Aave V3', category: 'lending'},
    '0x355b273974111508328155ccf65a7af434f24243': {name: 'Lido', category: 'staking'},
    '0x093cedc958bf07eb0063e6299e5b547292cf9ad4': {name: 'Sky', category: 'staking'},
    // Replaced by the 1.2.0 builds and the current trade adapters (2026-11-29).
    '0x393802ac334bbda1759144257a7cf3706a0d5c9c': {name: 'Aave V3', category: 'lending'},
    '0x76370182b73cd99189629d59a020f61416405020': {name: 'Lido', category: 'staking'},
    '0x86a67ff3ac7598b3df5ed3ea0ecf1d1cf6bfb1f4': {name: 'Sky', category: 'staking'},
    '0x8b2b9ae6dea163a382b02ff921fb3c3559769d10': {name: 'Uniswap Universal', category: 'amm'},
    '0x350f13cdc7311713ee6dac05dd3b9fd624536b02': {name: 'CoW Swap', category: 'intent'},
  },
  arbitrum: {
    '0x7e97befd060124ed648d77901398f4051a1cf1ed': {name: 'Sky', category: 'staking'},
    '0x5786f0ef83c4fc08ae372207707bb577e413c227': {name: 'Aave V3', category: 'lending'},
    '0x940e7be76d98c403fd85227174d377e94a32bb90': {name: 'Sky', category: 'staking'},
    '0x91496bb140a8899cf6f02429261d3e8cc46281e3': {name: 'Aave V3', category: 'lending'},
    '0x2576d292401c03985e41737a09bce9f1214fb7f3': {name: 'Uniswap Universal', category: 'amm'},
    '0x0936b90022eb22ae3329751573d22da26f1b1ad3': {name: 'CoW Swap', category: 'intent'},
  },
  bsc: {
    '0x30fb7e82ddd6f0fb6fb94ce117fc2dc33b90a615': {name: 'Aave V3', category: 'lending'},
    '0x6cc0ead62a10cd1444873b25314be1597e4dffdd': {name: 'Aave V3', category: 'lending'},
  },
  // Aave and Sky 1.0.0: deprecated on the Base guard 2026-11-16 by the 1.1.0 yield-fee builds. A
  // vault's clone of either is upgraded in place, so its history still names these.
  base: {
    '0x8e14e91f29066ccdd9e9e2db6bafe6fef7c14ac6': {name: 'Sky', category: 'staking'},
    '0xb3ff9df07f2901d97c07146d18093de914141ad3': {name: 'Aave V3', category: 'lending'},
    '0x9c512965bda7fa93d2a91824e06d28b81872db63': {name: 'Sky', category: 'staking'},
    '0xb1a6f3410337dc3a7f7dcb6983e85abd2bf1fba4': {name: 'Aave V3', category: 'lending'},
    '0xb5b4313d88b4aa68d03bd6467eb1460ffaf136e5': {name: 'Uniswap Universal', category: 'amm'},
    '0x646248f1ad34a4ef927726bd818c19107231322b': {name: 'CoW Swap', category: 'intent'},
  },
  sepolia: {
    '0x9c01f9b6ed7bbd86f7a309a3414595608ab9d80d': {name: 'Aave V3', category: 'lending'},
    '0x9f6d7b2defcf45cb837560209099083ddf59840a': {name: 'Lido', category: 'staking'},
  },
};

/** A retired adapter's address by name (see {RETIRED}), or null where the network had none. */
export function retiredAdapterByName(network: Network, name: string): Address | null {
  const hit = Object.entries(RETIRED[network] ?? {}).find(([, info]) => info.name.toLowerCase() === name.toLowerCase());
  return hit ? (hit[0] as Address) : null;
}

/**
 * What a protocol is CALLED on screen, where that differs from the adapter's registry name.
 *
 * The registry name is an identity — code compares against it ("is this the Lido adapter?") — so
 * it cannot carry a version the user should see. Lido's adapter wraps Lido V2, and a row that
 * says "Lido" beside a V2 position is naming the brand rather than the thing it routes to.
 *
 * Lives here rather than beside the icon, which is where it started: three screens render a
 * protocol name without rendering its mark, and a lookup kept in a component is one those
 * screens have to remember to import. The rule is about the name, so it sits with the names.
 */
const DISPLAY_NAME: Record<string, string> = {
  Lido: 'Lido V2',
  Sky: 'Sky V1',
  'CoW Swap': 'CoW Swap V1',
  UniswapX: 'UniswapX V1',
};
export const protocolDisplayName = (name: string) => DISPLAY_NAME[name] ?? name;

// See {shortAddress}: one formatter for every address the app prints.
const short = shortAddress;

// The server's config keys → the app's categories. `marketMaker` is dropped, as the guard reads drop 5.
const SERVED_CATEGORY: Record<string, ProtocolCategory> = {
  staking: 'staking',
  lending: 'lending',
  marketTrade: 'amm',
  intent: 'intent',
  bridge: 'bridge',
};
// The server names adapters as displayed ("Sky V1"); the app keys its routes by the short name.
const SHORT_NAME: Record<string, string> = Object.fromEntries(Object.entries(DISPLAY_NAME).map(([k, v]) => [v, k]));

// Keyed by network.
const served = new Map<string, Record<string, ProtocolInfo>>();

/** The adapters the catalog API serves for a network. See {loadCatalog}. */
export function registerServedProtocols(network: Network, rows: {address: string; category: string; name?: string}[]) {
  const out: Record<string, ProtocolInfo> = {};
  for (const r of rows) {
    const category = SERVED_CATEGORY[r.category];
    if (category && r.name) out[r.address.toLowerCase()] = {name: SHORT_NAME[r.name] ?? r.name, category};
  }
  // An empty answer (Arbitrum, before the server lists it) must not blank the vendored table.
  if (Object.keys(out).length) served.set(network, out);
}

/** The server's adapters; the vendored table until it has answered. */
const table = (network: Network): Record<string, ProtocolInfo> => served.get(network) ?? PROTOCOLS[network];

/**
 * Every adapter the guard is running, newest first — or the vendored table when it has not
 * answered yet.
 *
 * The table above is a BOOT FALLBACK and a name source, not the truth. The truth is on chain and
 * read by {fetchGuardProtocols}, which is what lets a vault move to a new release without this
 * app moving with it: when 1.0.3 split trading from liquidity, the routing changed in the guard
 * and every accessor below followed it. Shipping the addresses in the binary would mean a release
 * per chain per deployment — and the table was already behind, which is the whole argument: on
 * 2026-10-05 the guard served a market-maker adapter and a newer trade adapter on mainnet and
 * Base that the table had never heard of.
 */
function adapters(network: Network): {address: Address; category: ProtocolCategory}[] {
  const live = currentGuardProtocols(network);
  if (live) return live.map((p) => ({address: p.address, category: p.category}));
  return Object.entries(table(network)).map(([addr, info]) => ({address: addr as Address, category: info.category}));
}
const byCategory = (network: Network, category: ProtocolCategory): Address[] =>
  adapters(network)
    .filter((p) => p.category === category)
    .map((p) => p.address);

/**
 * What an address IS, for naming a history row or a position.
 *
 * The name still comes from the table, because the guard stores no names — it stores addresses
 * and categories. An adapter it knows and the table does not is named by its address, which is
 * what already happened for anything unrecognised. The CATEGORY, though, comes from the chain
 * where it can, so a row for an adapter deployed after this build still says which service it
 * belongs to.
 */
export function protocolMeta(network: Network, address: string): ProtocolInfo {
  // The served table replaces the built-in one, so a build it has moved past (a vault's Sky still in
  // 1.2.0 after the server lists 1.3.0) is named from the built-in table, not left as an address:
  // the positions merge recognises Sky and Lido by name, and an unnamed Sky row was kept beside the
  // live Sky read, the same sUSDS counted twice.
  const a = address.toLowerCase();
  const vendored = table(network)[a] ?? PROTOCOLS[network]?.[a] ?? RETIRED[network]?.[a];
  if (vendored) return vendored;
  const live = currentGuardProtocols(network)?.find((p) => p.address.toLowerCase() === address.toLowerCase());
  if (live?.category === 'bridge') return {name: BRIDGE_NAME, category: 'bridge'};
  return {name: short(address), category: live?.category ?? 'unknown'};
}

/**
 * The adapters that SWAP, newest first — what a market order is routed through.
 *
 * On a chain that has taken the AMM split this is the market-trade adapter alone, and the maker
 * adapter is deliberately absent: handing a swap to the liquidity adapter is not a degraded route,
 * it is a revert.
 */
export function ammAdapters(network: Network): Address[] {
  return byCategory(network, 'amm');
}

/**
 * The protocols that settle one kind of order, by display name, deduplicated.
 *
 * Which venue a trade goes through is already written down here, once, as the adapter's category:
 * a market order is handed to the `amm` adapter and a limit or TWAP order is posted as an
 * `intent`. The Trade sheet names its venue from this rather than from a list of its own, so a
 * chain with no CoW adapter says nothing instead of promising CoW Swap.
 */
export function venueNames(network: Network, category: ProtocolCategory): string[] {
  /**
   * The CANONICAL adapter only — the one an order will actually be routed through.
   *
   * It used to return every adapter the guard still lists in the category, which on mainnet is
   * three: the live trade adapter plus two superseded ones the guard keeps so an un-upgraded
   * vault can still resolve its clone. Naming all three told the user their order went three
   * places, and the two the vendored table has never heard of each rendered as a lettered disc
   * showing "0" — the first character of a shortened address.
   */
  const [canonical] = byCategory(network, category);
  if (!canonical) return [];
  return [protocolMeta(network, canonical).name];
}

/** The adapters that post INTENTS — what a limit or TWAP order is signed against. */
export function intentAdapters(network: Network): Address[] {
  return byCategory(network, 'intent');
}

/** Does this name come from the registry, or is it a shortened address standing in for one? */
export const isNamedProtocol = (name: string) => !name.startsWith('0x');

/** Every known adapter for a network (all categories) — for protocol allowlist management. */
export function allAdapters(
  network: Network,
): {address: Address; name: string; category: ProtocolCategory}[] {
  return adapters(network).map((p) => ({address: p.address, name: protocolMeta(network, p.address).name, category: p.category}));
}

/** Yield adapters (staking + lending) for a network — the auto-yield route options. */
export function yieldAdapters(
  network: Network,
): {address: Address; name: string; category: ProtocolCategory}[] {
  return allAdapters(network).filter((p) => p.category === 'staking' || p.category === 'lending');
}

/**
 * Resolve a protocol adapter address by display name (e.g. "Sky", "Aave V3"). Null if unknown.
 *
 * The name comes from the table, but the address has to be one the guard still runs. On Base the
 * guard replaced CoW 0x6462… with 0x923B… on 2026-10-21 while the served and vendored tables kept
 * the old one — and every call naming a deprecated adapter reverts, so a position-funded limit
 * order's approval was refused. When the guard no longer lists the table's address, the answer is
 * the live adapter of the same category that the table names as nothing else: its replacement.
 */
export function adapterByName(network: Network, name: string): Address | null {
  const t = table(network);
  const hit = Object.entries(t).find(([, info]) => info.name.toLowerCase() === name.toLowerCase());
  if (!hit) return null;
  const [address, info] = hit;
  const live = currentGuardProtocols(network);
  // A table saved before the guard swapped this adapter (the served catalog is cached on the phone)
  // can still name one the guard has retired, and every call naming it reverts — Base's Aave 1.0.0
  // after the 1.1.0 yield-fee build replaced it. Until the guard is read, the build's own table,
  // which knows it is retired, answers instead.
  if (!live && RETIRED[network]?.[address]) {
    const current = Object.entries(PROTOCOLS[network]).find(([, i]) => i.name.toLowerCase() === name.toLowerCase());
    if (current) return current[0] as Address;
  }
  if (!live || live.some((p) => p.address.toLowerCase() === address)) return address as Address;
  // ponytail: assumes one unnamed live adapter per category; two replaced at once in one category
  // (Sky AND Lido) would be ambiguous — read lineages if that ever happens.
  const replacement = live.find((p) => p.category === info.category && !t[p.address.toLowerCase()]);
  return replacement?.address ?? (address as Address);
}

/**
 * The adapter to call for `address`: itself, or — when the guard has retired it — the adapter that
 * replaced it under the same name. A screen opened from a route or a position read before the swap
 * still carries the old address, and the vault refuses every call naming a retired adapter.
 */
export function currentAdapter(network: Network, address: Address): Address {
  const retired = RETIRED[network]?.[address.toLowerCase()];
  if (!retired) return address;
  return adapterByName(network, retired.name) ?? address;
}

export type {Address};
