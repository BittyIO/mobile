/**
 * Whether a multicall's failed entry is the CONTRACT's answer. When the node itself does not answer, viem gives
 * every entry the failure of the one call that carried them all (`aggregate3`): nothing was said about any.
 */
export const contractSaidNo = (error: unknown): boolean => (error as {functionName?: string} | undefined)?.functionName !== 'aggregate3';

/** Rates kept for the next launch, dropped once this old. */
const KEPT_MS = 24 * 3600 * 1000;
export type Rates = {assetApy: Map<string, number>; protocolApy: Map<string, number>};

export const saveRates = (of: Record<string, Rates>, now: number): string =>
  JSON.stringify({at: now, of: Object.fromEntries(Object.entries(of).map(([n, r]) => [n, [[...r.assetApy], [...r.protocolApy]]]))});

export function savedRates(raw: string | undefined, now: number): Record<string, Rates> {
  try {
    const {at, of} = JSON.parse(raw ?? '') as {at: number; of: Record<string, [[string, number][], [string, number][]]>};
    if (!(now - at < KEPT_MS)) return {};
    return Object.fromEntries(Object.entries(of).map(([n, [a, p]]) => [n, {assetApy: new Map(a), protocolApy: new Map(p)}]));
  } catch {
    return {};
  }
}
