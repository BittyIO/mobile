/**
 * One wallet's Guard over its networks, in as few lines as say it: `same` where they are all alike, else a line a
 * level, the weakest first, with the networks on it.
 */
export function guardLines<N extends string, L extends string | number>(
  on: {network: N; shield: number; level: L; delay: bigint}[],
): {same: {level: L; delay: bigint} | null; lines: {level: L; networks: N[]}[]} {
  const first = on[0];
  if (!first) return {same: null, lines: []};
  if (on.every((g) => g.level === first.level && g.delay === first.delay)) return {same: {level: first.level, delay: first.delay}, lines: []};
  const lines: {level: L; networks: N[]}[] = [];
  for (const g of [...on].sort((a, b) => a.shield - b.shield)) {
    const line = lines.find((l) => l.level === g.level);
    if (line) line.networks.push(g.network);
    else lines.push({level: g.level, networks: [g.network]});
  }
  return {same: null, lines};
}
