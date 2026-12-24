/**
 * Watch lists as one set for every network, made out of the sets each network used to keep.
 *
 * `idOf` says which symbols are the same asset (ETH is WETH on one network and ETH on another).
 */
export type StoredList = {id: string; name: string; symbols: string[]; preset?: 'stocks'; picked?: string[]};
export type Shared<L extends StoredList> = {lists: L[]; order: Record<string, string[]>};
/** What one network had saved. `have`: the assets it offers, so a default missing here can be told from one it never had. */
export type NetworkLists<L extends StoredList> = {lists: L[]; order: Record<string, string[]>; have: string[]};

type IdOf = (symbol: string) => string;

/** `symbols` with each asset once, the first way it is written. */
export function eachOnce(symbols: string[], idOf: IdOf): string[] {
  const seen = new Set<string>();
  return symbols.filter((s) => !seen.has(idOf(s)) && !!seen.add(idOf(s)));
}

/**
 * Several networks' lists as one set. Lists of the same name become one, and so do the app's own
 * Stocks lists; every other list stays as it is. The built-in list (`defaultId`) is one too: what is
 * on any network's, less a default the owner took off somewhere and never ticked anywhere.
 */
export function shareLists<L extends StoredList>(nets: NetworkLists<L>[], defaults: string[], defaultId: string, idOf: IdOf): Shared<L> {
  const out: L[] = [];
  const order: Record<string, string[]> = {};
  const byName = new Map<string, L>();
  const join = (into: L, l: L) => {
    into.symbols = eachOnce([...into.symbols, ...l.symbols], idOf);
    const picked = eachOnce([...(into.picked ?? []), ...(l.picked ?? [])], idOf);
    if (picked.length) into.picked = picked;
  };
  const builtIns = nets.flatMap((n) => n.lists.filter((l) => l.id === defaultId).map((l) => ({l, have: new Set(n.have.map(idOf))})));
  const first = {id: defaultId, name: '', symbols: [...defaults]} as unknown as L;
  for (const {l} of builtIns) join(first, l);
  const picked = new Set((first.picked ?? []).map(idOf));
  const takenOff = new Set(
    defaults.map(idOf).filter((id) => !picked.has(id) && builtIns.some(({l, have}) => have.has(id) && !l.symbols.some((s) => idOf(s) === id))),
  );
  first.symbols = first.symbols.filter((s) => !takenOff.has(idOf(s)));
  out.push(first);

  for (const n of nets)
    for (const l of n.lists) {
      if (l.id === defaultId) continue;
      const name = l.name.trim().toLowerCase();
      const key = name ? `name:${name}` : l.preset ? `preset:${l.preset}` : null;
      const same = key ? byName.get(key) : undefined;
      const moved = n.order[l.id] ?? [];
      if (same) {
        join(same, l);
        order[same.id] = eachOnce([...(order[same.id] ?? []), ...moved], idOf);
        continue;
      }
      let id = l.id;
      for (let i = 2; out.some((x) => x.id === id); i++) id = `${l.id}-${i}`;
      const own = {...l, id, symbols: eachOnce(l.symbols, idOf)};
      out.push(own);
      order[id] = moved;
      if (key) byName.set(key, own);
    }
  return {lists: out, order};
}
