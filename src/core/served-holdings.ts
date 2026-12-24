/** One network of GET /api/holdings: what an address holds there, amounts in raw units. */
export type ServedNetwork = {
  network: string;
  /** When the server read it, ms. */
  at: number;
  native: string;
  balances: Record<string, string>;
  failed: string[];
  vault: null | {
    owner: string;
    ownerIsContract: boolean;
    positions: {protocol: string; asset: string; kind: string; balance: string}[];
    positionsStale: boolean;
    looseSteth: string;
    queued: string;
    flows: null | {stake: ServedFlows; supply: ServedFlows};
  };
  prices: Record<string, number>;
  stats: Record<string, {change24h: number | null}>;
};
export type ServedFlows = Record<string, {staked?: string; unstaked?: string; supplied?: string; withdrawn?: string}>;

/** Older than this, the figures are shown and asked for once more: the server reads new ones meanwhile. */
const AGED_MS = 45_000;

/** The balance of each of `tokens`, or null when any was not read: those figures are not a whole answer. */
export function servedAmounts(s: ServedNetwork, tokens: string[]): bigint[] | null {
  const failed = new Set(s.failed.map((a) => a.toLowerCase()));
  const out: bigint[] = [];
  for (const t of tokens) {
    const raw = s.balances[t.toLowerCase()];
    if (raw == null || failed.has(t.toLowerCase())) return null;
    out.push(BigInt(raw));
  }
  return out;
}

export const servedAged = (s: ServedNetwork, now: number): boolean => now - s.at > AGED_MS || !!s.vault?.positionsStale;
