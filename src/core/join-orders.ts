/** Asked of each of `items`, `atOnce` at a time; the answers in the order of the items. */
export async function inTurns<T, R>(items: T[], atOnce: number, ask: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await ask(items[i]);
    }
  };
  await Promise.all(Array.from({length: Math.min(atOnce, items.length)}, work));
  return out;
}

/** The lists of several accounts as one, each entry saying whose it is (`wallet`): what is done to it is done by that one. */
export const tagged = <T extends object>(of: {wallet?: number; list: T[]}[]): (T & {wallet?: number})[] => of.flatMap(({wallet, list}) => list.map((x) => ({...x, wallet})));

export const joinMaps = <V>(maps: Map<string, V>[]): Map<string, V> => new Map(maps.flatMap((m) => [...m]));
