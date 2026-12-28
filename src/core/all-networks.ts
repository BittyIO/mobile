/** One network's holdings as last read. `rows` null: never read. `stale`: the last read failed or is not in yet. */
export type NetworkSlot<R> = {network: string; rows: R[] | null; stale: boolean};

/**
 * Several networks as one list and one total, largest first.
 *
 * `missing` names every network whose latest figure is not in it, so a total that is short of one is
 * never shown as if it were whole. `known` is false until any network has been read.
 */
export function joinNetworks<R extends {usd: number | null; total: number | null}>(slots: NetworkSlot<R>[]) {
  const rows = slots
    .flatMap((s) => (s.rows ?? []).filter((r) => r.total == null || r.total > 0).map((r) => ({...r, network: s.network})))
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
  return {
    rows,
    total: rows.reduce((sum, r) => sum + (r.usd ?? 0), 0),
    known: slots.some((s) => s.rows != null),
    missing: slots.filter((s) => s.stale || s.rows == null).map((s) => s.network),
  };
}

/**
 * Whether each row can be moved from this phone, by whether the key that owns it there (`owner`) is on
 * the phone NOW: saved rows outlive a seed phrase being imported or deleted. A row that names no owner
 * is left as it is.
 */
export function markViewOnly<R extends {owner?: string; viewOnly?: boolean}>(rows: R[], onPhone: (owner: string) => boolean): R[] {
  const known = new Map<string, boolean>();
  return rows.map((r) => {
    if (!r.owner) return r;
    if (!known.has(r.owner)) known.set(r.owner, onPhone(r.owner));
    return {...r, viewOnly: !known.get(r.owner)};
  });
}

type Held = {
  symbol: string;
  network: string;
  free: number | null;
  yielding: number;
  lending: number;
  earned: number;
  total: number | null;
  usd: number | null;
  legs: object[];
  viewOnly?: boolean;
};

/**
 * The same asset on several networks as one row: its amounts and values added up, the rest (icon,
 * price, address) the largest one's, and the networks' own rows behind it in `parts`, largest first.
 *
 * `idOf` says which rows are the same asset. An amount not known on one network leaves the others'
 * sum standing; that network is named as missing beside the total.
 */
export function mergeAssets<R extends Held>(rows: R[], idOf: (r: R) => string): (R & {parts: R[]})[] {
  const groups = new Map<string, R[]>();
  for (const r of rows) {
    const id = idOf(r);
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  const add = (parts: R[], k: 'free' | 'total' | 'usd') => {
    const known = parts.map((p) => p[k]).filter((v): v is number => v != null);
    return known.length ? known.reduce((a, b) => a + b, 0) : null;
  };
  const sum = (parts: R[], k: 'yielding' | 'lending' | 'earned') => parts.reduce((a, p) => a + p[k], 0);
  return [...groups.values()]
    .map((g) => {
      const parts = [...g].sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0) || (b.total ?? 0) - (a.total ?? 0));
      return {
        ...parts[0],
        free: add(parts, 'free'),
        yielding: sum(parts, 'yielding'),
        lending: sum(parts, 'lending'),
        earned: sum(parts, 'earned'),
        total: add(parts, 'total'),
        usd: add(parts, 'usd'),
        legs: parts.flatMap((p) => p.legs),
        viewOnly: parts.every((p) => p.viewOnly),
        parts,
      };
    })
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0));
}

/**
 * Which of an asset's `parts` to open Trade on, of those `can` lets: in the wallet with the most of it on all its networks
 * together, where the most of that is; one this phone can move before one it only sees; with none anywhere, the network in
 * `front`. The page has the others to choose.
 */
export function placeToTrade<R extends Pick<Held, 'usd' | 'total' | 'viewOnly'> & {network?: string; wallet?: number}>(parts: R[], can: (r: R) => boolean, front: string): R | null {
  const open = parts.filter(can);
  const inWallet = (p: R, k: 'usd' | 'total') => open.reduce((sum, r) => sum + (r.wallet === p.wallet && !!r.viewOnly === !!p.viewOnly ? (r[k] ?? 0) : 0), 0);
  return (
    open
      .map((part) => ({part, usd: inWallet(part, 'usd'), total: inWallet(part, 'total')}))
      .sort(
        (a, b) =>
          Number(!!a.part.viewOnly) - Number(!!b.part.viewOnly) ||
          b.usd - a.usd ||
          b.total - a.total ||
          (b.part.usd ?? 0) - (a.part.usd ?? 0) ||
          (b.part.total ?? 0) - (a.part.total ?? 0) ||
          Number(b.part.network === front) - Number(a.part.network === front),
      )[0]?.part ?? null
  );
}

type LegLike = {protocol: string; kind: 'staked' | 'supplied' | 'unstaking'; amount: number; earned: number};
const KINDS = ['staked', 'supplied', 'unstaking'];

/**
 * An asset's positions with the same protocol's on several networks added up, `nameOf` saying which
 * are the same one: yielding first, then lending, then what is on its way out, each largest first.
 */
export function mergeLegs<L extends LegLike>(legs: L[], nameOf: (protocol: string) => string): L[] {
  const by = new Map<string, L>();
  for (const l of legs) {
    const id = `${l.kind}:${nameOf(l.protocol)}`;
    const had = by.get(id);
    by.set(id, had ? {...had, amount: had.amount + l.amount, earned: had.earned + l.earned} : l);
  }
  return [...by.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.amount - a.amount);
}
