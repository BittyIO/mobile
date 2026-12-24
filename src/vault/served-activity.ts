/**
 * A smart wallet's history on several networks, from one request to the server, which keeps the answer
 * ready (web /api/activity). The phone used to ask for each network's transfers, failed attempts, CoW
 * orders and bridges itself, and a network showed nothing until the slowest of them had answered.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import type {Address} from 'viem';
import {API_BASE, apiFetch, isTronNetwork, type Network} from '@/core/chain';
import type {Attempt} from './attempts';
import type {AcrossDeposit} from './bridge';
import type {CowOrder, CowTrade} from './limit';
import type {TransferFeed} from './transactions';

export type ServedActivity = {
  network: Network;
  /** When the server read it, ms; 0 when it was not brought up to the chain. */
  at: number;
  feed: TransferFeed;
  attempts: Attempt[];
  /** Null: not read, or CoW is not there. */
  cow: null | {trades: CowTrade[]; orders: CowOrder[]};
  across: null | AcrossDeposit[];
};

/** Per network: its history; null when the phone has to read it itself; absent while awaited. */
export type Served = Partial<Record<Network, ServedActivity | null>>;

const WAIT_MS = 12_000;
/** Older than this, it is shown and asked for again: the server reads a new one meanwhile. */
const AGED_MS = 30_000;
/** A first history is built behind the answer that lacks it, and takes most of a minute. */
const AGAIN_MS = [4_000, 8_000, 15_000, 20_000];

/** The last answers of this run of the app, for a page opened again. */
const kept = new Map<string, ServedActivity>();
const keyOf = (address: string, network: string) => `${network}:${address.toLowerCase()}`;

type Answer = {got: ServedActivity[]; missing: Network[]};
async function ask(address: Address, networks: Network[], fresh: boolean): Promise<Answer | null> {
  try {
    const res = await apiFetch(`${API_BASE}/api/activity?address=${address}&networks=${networks.join(',')}${fresh ? '&fresh=1' : ''}`, undefined, WAIT_MS);
    if (!res.ok) return null;
    const json = (await res.json()) as {networks?: ServedActivity[]; missing?: Network[]};
    return {got: json.networks ?? [], missing: json.missing ?? []};
  } catch {
    return null;
  }
}

/**
 * `address`'s history on each of `networks`. `reload` changing reads the chain again (a pull). Not for
 * a general wallet (`on` false) or Tron, whose history the server does not keep: those are null, for
 * the phone to read, and so is everything when the server does not answer.
 */
export function useServedActivity(address: Address | null, networks: Network[], on: boolean, reload: number): {served: Served; loading: boolean} {
  const key = `${on}|${address ?? ''}|${networks.join(',')}`;
  const start = (): Served => {
    const out: Served = {};
    for (const n of networks) {
      const had = address ? kept.get(keyOf(address, n)) : undefined;
      if (!on || !address || isTronNetwork(n)) out[n] = null;
      else if (had) out[n] = had;
    }
    return out;
  };
  const [state, setState] = useState<{key: string; served: Served; loading: boolean}>(() => ({key, served: start(), loading: on}));
  const now = state.key === key ? state : {key, served: start(), loading: on};
  const lastReload = useRef(reload);

  const run = useCallback(
    (fresh: boolean) => {
      let live = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const wanted = networks.filter((n) => !isTronNetwork(n));
      if (!on || !address || wanted.length === 0) {
        setState({key, served: start(), loading: false});
        return () => {};
      }
      setState((s) => ({key, served: s.key === key ? s.served : start(), loading: true}));
      const step = async (ask_: Network[], first: boolean, tries: number) => {
        const answer = await ask(address, ask_, first && fresh);
        if (!live) return;
        const put: Served = {};
        for (const s of answer?.got ?? []) {
          const had = kept.get(keyOf(address, s.network));
          // An older copy never replaces a newer one.
          if (had && had.at > s.at) continue;
          kept.set(keyOf(address, s.network), s);
          put[s.network] = s;
        }
        const last = !answer || tries >= AGAIN_MS.length;
        const missing = answer ? answer.missing : ask_;
        // Not coming from the server: the phone reads what it has nothing for.
        if (last) for (const n of missing) if (!kept.has(keyOf(address, n))) put[n] = null;
        const aged = (answer?.got ?? []).filter((s) => Date.now() - s.at > AGED_MS).map((s) => s.network);
        const more = last ? [] : [...missing, ...(tries < 2 ? aged : [])];
        // Spinning only for what has nothing on show; a refresh of rows already there is silent.
        setState((s) => (s.key === key ? {key, served: {...s.served, ...put}, loading: !last && missing.length > 0} : s));
        if (more.length) timer = setTimeout(() => void step(more, false, tries + 1), AGAIN_MS[tries]);
      };
      void step(wanted, true, 0);
      return () => {
        live = false;
        clearTimeout(timer);
      };
    },
    // `key` stands for the address, the networks and `on`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  useEffect(() => {
    const fresh = lastReload.current !== reload;
    lastReload.current = reload;
    return run(fresh);
  }, [run, reload]);
  return {served: now.served, loading: now.loading};
}
