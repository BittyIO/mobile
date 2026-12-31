import {useCallback, useEffect, useRef, useState} from 'react';
import {apiFetch, apiUrl, type Network} from '@/core/chain';
import {sumDays} from '@/core/daily-sum';

/**
 * What one Earn position made each day, from the server (GET /api/ethereum/vaults/earnings).
 *
 * Days are UTC for everyone — the server's calendar, not the phone's — so the same day shows the
 * same figure on every device and on the web, and a trip across time zones never splits or doubles
 * one. The server reads the position's balance at each day's last block and takes out what was
 * deposited or withdrawn that day; see web dailyEarnings.ts.
 */
export type DailyEarning = {
  /** YYYY-MM-DD, UTC. */
  day: string;
  /** Raw units of the asset. Null for a day the server cannot tell from a missing deposit record. */
  earned: bigint | null;
  /** The position at the day's close — for today, now. */
  balance: bigint;
};

export type DailyEarnings = {today: string; days: DailyEarning[]};

export async function fetchDailyEarnings(
  vault: string,
  network: Network,
  protocol: string,
  asset: string,
): Promise<DailyEarnings> {
  const base = apiUrl(`/api/ethereum/vaults/earnings/${vault}`, network);
  // The first visit to a long-held position reads a year of past balances on the server: give it time.
  const res = await apiFetch(`${base}&protocol=${protocol}&asset=${asset}`, undefined, 60_000);
  if (!res.ok) throw new Error(`earnings ${res.status}`);
  const j = (await res.json()) as {data?: {today?: string; days?: {day: string; earned: string | null; balance: string}[]}};
  const days = (j.data?.days ?? []).map((d) => ({
    day: d.day,
    earned: d.earned == null ? null : BigInt(d.earned),
    balance: BigInt(d.balance),
  }));
  return {today: j.data?.today ?? new Date().toISOString().slice(0, 10), days};
}

/** How many accounts are asked about at once: each can read a year of past balances on the server. */
const AT_ONCE = 4;

/** The daily earnings of that position of all of `vaults` together, loaded on mount and again whenever `nonce` changes (a pull). All of them or none: short of one, a day would say too little. */
export function useDailyEarnings(vaults: string[], network: Network, protocol: string, asset: string, nonce = 0) {
  const [data, setData] = useState<DailyEarnings | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const vault = vaults.join(',');
  const asked = useRef(0);
  const load = useCallback(async () => {
    if (!vault) return;
    const mine = ++asked.current;
    setLoading(true);
    try {
      const got: DailyEarnings[] = [];
      const all = vault.split(',');
      for (let i = 0; i < all.length; i += AT_ONCE) got.push(...(await Promise.all(all.slice(i, i + AT_ONCE).map((v) => fetchDailyEarnings(v, network, protocol, asset)))));
      // Another account was chosen meanwhile.
      if (mine !== asked.current) return;
      setData(got.length === 1 ? got[0] : sumDays(got));
      setError(false);
    } catch {
      if (mine === asked.current) setError(true);
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, [vault, network, protocol, asset]);
  useEffect(() => {
    setData(null);
  }, [vault, network, protocol, asset]);
  useEffect(() => {
    void load();
  }, [load, nonce]);
  return {data, error, loading};
}
