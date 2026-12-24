import type {Network} from '@/core/chain';

export type WaitingAnswer<R> = {networks: {network: Network; messages: R[]}[]; missing?: Network[]};

/**
 * What a multisig has waiting on each of `networks`, `put` as each is known: from one request to the
 * server for them all (`all`; null from a server without it), and the ones it did not answer asked one
 * by one (`one`), so that the slowest holds up only itself.
 *
 * It signs on each network apart, and need not exist on them all: where there is none, nothing waits.
 * Returned are those that could not be read, of which nothing is known: what was known stands.
 */
export async function readWaiting<R>(
  networks: Network[],
  ask: {all: () => Promise<WaitingAnswer<R> | null>; one: (network: Network) => Promise<R[]>},
  put: (network: Network, rows: R[]) => void,
): Promise<{network: Network; error: string}[]> {
  if (!networks.length) return [];
  const answer = await ask.all().catch(() => null);
  const answered = new Set<Network>();
  for (const {network, messages} of answer?.networks ?? []) {
    if (!networks.includes(network)) continue;
    answered.add(network);
    put(network, messages);
  }
  const failed: {network: Network; error: string}[] = [];
  await Promise.all(
    networks
      .filter((n) => !answered.has(n))
      .map(async (network) => {
        try {
          put(network, await ask.one(network));
        } catch (e) {
          if ((e as {reason?: string})?.reason === 'safe-not-found') put(network, []);
          else failed.push({network, error: String((e as Error)?.message ?? e)});
        }
      }),
  );
  return failed;
}
