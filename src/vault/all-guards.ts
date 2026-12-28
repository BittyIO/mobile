/**
 * A smart wallet's Guard on several networks: what is in force, what is waiting, what changed before.
 *
 * Shown first from one request to the server, which keeps the answer ready (web /api/guard). That is
 * only the head start: Guard is where an owner sees a change they did not make, so on its own page the
 * phone reads every vault itself too, and what it read replaces what the server said. Nothing is ever
 * cancelled on the server's word (`checked`). The histories come from the server alone, as before.
 */
import {useCallback, useMemo} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {create} from 'zustand';
import {API_BASE, apiFetch, isTronNetwork, type Network} from '@/core/chain';
import {GUARD_LEVELS, guardShieldOf, type ShieldKind} from '@/core/new-vault-defaults';
import {valuesInForce, type RiskValues} from '@/core/safety-levels';
import {payeeChainOf} from './payments';
import {
  changeFrom,
  delaysFrom,
  fetchSecurityHistory,
  fetchTimelockHistory,
  getRiskConfig,
  isOpenRiskVersion,
  readPendingOrNull,
  strengthenedFrom,
  type PendingChange,
  type SecurityHistoryItem,
  type ServedChange,
  type ServedDelay,
  type ServedStrengthening,
  type TimelockHistoryItem,
} from './risk';

export type GuardSource = {network: Network; address: Address};

export type NetworkGuard = {
  /** The numbers in force; null until read, or when they cannot be. */
  risk: RiskValues | null;
  /** What is waiting, soonest first; null until read, or when it cannot be. */
  pending: PendingChange[] | null;
  /** The server says there is a vault there; undefined until it has. */
  active?: boolean;
  /** `pending` is this phone's own read. */
  checked: boolean;
  /** This phone's read has come back, well or not. */
  settled: boolean;
  /** Undefined while the first read is out, null when the server could not say. */
  delays?: TimelockHistoryItem[] | null;
  strengthened?: SecurityHistoryItem[] | null;
  /** When the phone last read it, ms: an older served answer does not replace that. */
  readAt: number;
};

type Served = {
  network: Network;
  at: number;
  active: boolean;
  version: string | null;
  risk: null | Record<keyof RiskValues, string>;
  pending: (ServedChange & {at: number; from?: string; chainId?: string})[];
  delays: ServedDelay[] | null;
  strengthened: ServedStrengthening[] | null;
};

const NEW: NetworkGuard = {risk: null, pending: null, checked: false, settled: false, readAt: 0};
const WAIT_MS = 12_000;
const keyOf = (s: GuardSource) => `${s.network}:${s.address.toLowerCase()}`;

const useGuardStore = create<{byKey: Record<string, NetworkGuard>}>(() => ({byKey: {}}));
const put = (s: GuardSource, change: (had: NetworkGuard) => Partial<NetworkGuard>) =>
  useGuardStore.setState(({byKey}) => {
    const had = byKey[keyOf(s)] ?? NEW;
    return {byKey: {...byKey, [keyOf(s)]: {...had, ...change(had)}}};
  });

/** `1003002` as `1.3.2`. */
const versionOf = (v: string | null) => {
  const n = Number(v ?? 0);
  return n ? `${Math.floor(n / 1_000_000)}.${Math.floor(n / 1000) % 1000}.${n % 1000}` : null;
};

function waitingFrom(rows: Served['pending']): PendingChange[] {
  return rows.flatMap((r): PendingChange[] => {
    const c = changeFrom(r, BigInt(r.at));
    if (!c) return [];
    if (c.kind === 'whitelistAdd' || c.kind === 'whitelistRemove') return [{...c, chain: payeeChainOf(BigInt(r.chainId ?? 0))}];
    return ['newOwner', 'newAssetManager'].includes(c.kind) || r.from == null ? [c] : [{...c, from: BigInt(r.from)} as PendingChange];
  });
}

function putServed(s: GuardSource, g: Served) {
  put(s, (had) => ({
    active: g.active,
    ...(!g.active
      ? // Not activated there yet: nothing guards it and nothing waits, said at once rather than after
        // the phone's own read, which says what it will start with and replaces this.
        {risk: had.risk ?? GUARD_LEVELS[0], pending: had.pending ?? []}
      : had.readAt > g.at
      ? {}
      : {
          risk: g.risk
            ? valuesInForce({
                read: true,
                open: isOpenRiskVersion(versionOf(g.version)),
                timelock: BigInt(g.risk.timelock),
                sendDailyAllowance: BigInt(g.risk.sendDailyAllowance),
                marketTradeDailyLossAllowance: BigInt(g.risk.marketTradeDailyLossAllowance),
              })
            : had.risk,
          pending: had.checked ? had.pending : waitingFrom(g.pending),
        }),
    ...(g.delays && {delays: delaysFrom(g.delays)}),
    ...(g.strengthened && {strengthened: strengthenedFrom(g.strengthened)}),
  }));
}

/** One request for two that ask the same at once: Home's wallets and its Quick actions. */
const asking = new Map<string, Promise<Served[]>>();
function fetchGuard(url: string): Promise<Served[]> {
  const out = asking.get(url);
  if (out) return out;
  const got = (async () => {
    const res = await apiFetch(url, undefined, WAIT_MS);
    return res.ok ? (((await res.json()) as {networks?: Served[]}).networks ?? []) : [];
  })().finally(() => asking.delete(url));
  asking.set(url, got);
  return got;
}

/** Ask the server for all of them; the ones it answered. One request an address: nearly always one. */
async function askServer(sources: GuardSource[], fresh: boolean): Promise<Map<GuardSource, Served>> {
  const got = new Map<GuardSource, Served>();
  const byAddress = new Map<string, GuardSource[]>();
  for (const s of sources) {
    if (isTronNetwork(s.network)) continue;
    const a = s.address.toLowerCase();
    byAddress.set(a, [...(byAddress.get(a) ?? []), s]);
  }
  await Promise.all(
    [...byAddress].map(async ([address, on]) => {
      try {
        for (const g of await fetchGuard(`${API_BASE}/api/guard?address=${address}&networks=${on.map((s) => s.network).join(',')}${fresh ? '&fresh=1' : ''}`)) {
          const s = on.find((x) => x.network === g.network);
          if (!s) continue;
          got.set(s, g);
          putServed(s, g);
        }
      } catch {
        // The phone reads them itself.
      }
    }),
  );
  return got;
}

async function readHere(s: GuardSource) {
  const readAt = Date.now();
  const [risk, pending] = await Promise.all([getRiskConfig(s.address, s.network), readPendingOrNull(s.address, s.network)]);
  put(s, (had) => ({
    settled: true,
    ...(risk.read && {risk: valuesInForce(risk), readAt}),
    ...(pending ? {pending, checked: true, readAt} : {checked: false, pending: had.pending}),
  }));
}

/** A history the all-networks answer did not carry, from the endpoint that works it out. */
async function readHistories(s: GuardSource, had: Served | undefined) {
  await Promise.all([
    had?.delays ?? fetchTimelockHistory(s.address, s.network).then((delays) => put(s, (x) => ({delays: delays ?? x.delays ?? null}))),
    had?.strengthened ??
      fetchSecurityHistory(s.address, s.network).then((strengthened) => put(s, (x) => ({strengthened: strengthened ?? x.strengthened ?? null}))),
  ]);
}

const sigOf = (sources: GuardSource[]) => sources.map(keyOf).join(',');
function useSources(sources: GuardSource[]) {
  const sig = sigOf(sources);
  // The list is made anew on every render; `sig` is what it is.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => sources, [sig]);
}

/**
 * Guard on each of `sources`, for its page, and `load` to read them all again. `brief`: many wallets' at once, without
 * the histories, and read here only where there is a wallet or the server did not say.
 */
export function useGuards(sources: GuardSource[], brief = false): {guards: (GuardSource & NetworkGuard)[]; load: (fresh?: boolean) => Promise<void>} {
  const list = useSources(sources);
  const byKey = useGuardStore((s) => s.byKey);
  const load = useCallback(
    async (fresh = false) => {
      if (brief) {
        const got = await askServer(list, fresh);
        await Promise.all(list.filter((s) => got.get(s)?.active !== false).map(readHere));
        return;
      }
      await Promise.all([
        askServer(list, fresh).then((got) => Promise.all(list.map((s) => readHistories(s, got.get(s))))),
        ...list.map(readHere),
      ]);
    },
    [list, brief],
  );
  return {guards: useMemo(() => list.map((s) => ({...s, ...(byKey[keyOf(s)] ?? NEW)})), [list, byKey]), load};
}

export type GuardSummary = {weakest: ShieldKind; waiting: number};

function summed(list: GuardSource[], byKey: Record<string, NetworkGuard>): GuardSummary | null {
  const there = list.map((s) => byKey[keyOf(s)]).filter((g): g is NetworkGuard => !!g?.active);
  const levels = there.flatMap((g) => (g.risk ? [guardShieldOf(g.risk)] : []));
  if (!levels.length) return null;
  const now = Date.now() / 1000;
  return {
    weakest: Math.min(...levels) as ShieldKind,
    waiting: there.reduce((n, g) => n + (g.pending ?? []).filter((p) => Number(p.at) > now).length, 0),
  };
}

/** Asks the server as the page comes into view, and again on a pull (`nonce`). */
function useAsked(sources: GuardSource[], on: boolean, nonce: number) {
  const list = useSources(sources);
  const ask = useCallback(() => {
    if (on) void askServer(list, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, list, nonce]);
  useFocusEffect(ask);
  return list;
}

/**
 * For Overview's Guard button: the weakest shield among the networks the wallet is activated on, and
 * how many changes are waiting on them all. Null until the server has said (or while `on` is false).
 */
export function useGuardSummary(sources: GuardSource[], on: boolean, nonce: number): GuardSummary | null {
  const list = useAsked(sources, on, nonce);
  const byKey = useGuardStore((s) => s.byKey);
  return useMemo(() => (on ? summed(list, byKey) : null), [on, list, byKey]);
}
