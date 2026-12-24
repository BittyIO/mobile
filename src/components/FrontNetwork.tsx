import {useEffect, useRef} from 'react';
import {getFocusedRouteNameFromRoute, useIsFocused, useRoute} from '@react-navigation/native';
import {NETWORK_FEATURES} from '@/core/chain';
import {betterFront} from '@/core/front-rule';
import {useNetwork} from '@/core/network-store';
import {actOn, useShowsAll} from '@/core/network-view';
import {useAllHoldings} from '@/vault/all-holdings';

/**
 * With every network on show, the one in front is only where Trade, Settings and the actions start.
 * Once for each wallet, it is moved off a network the wallet has nothing on, to where it has the most
 * ({betterFront}). A network picked by hand since is left alone, and so is one chosen to be shown alone.
 *
 * Draws nothing: a component of its own, so that its reads do not redraw the tabs.
 */
export function FrontNetwork() {
  const on = useShowsAll();
  const front = useNetwork((s) => s.network);
  // Read by the Overview and Earn; here only looked at, the last saved figures included.
  const all = useAllHoldings(false);
  const focused = useIsFocused();
  const tab = getFocusedRouteNameFromRoute(useRoute()) ?? 'Overview';
  const seen = useRef({wallet: '', front, settled: false});
  const wallet = all.accounts.map((a) => `${a.network}:${a.address}`).join(',');
  // Every network has answered or failed, and the one in front is not merely unknown.
  const known = all.ready && (!all.accounts.some((a) => a.network === front) || all.slotOf(front) != null);
  useEffect(() => {
    if (!on || !wallet) return;
    let s = seen.current;
    const first = s.wallet !== wallet;
    if (first) s = seen.current = {wallet, front, settled: false};
    if (s.front !== front) s.settled = true;
    // Never under a page pushed over the tabs, nor, once it is open, under an order being written.
    if (s.settled || !known || !focused || (tab === 'Market' && !first)) return;
    const worthOf = (own: boolean) =>
      all.accounts
        .filter((a) => NETWORK_FEATURES[a.network].defi)
        .map((a) => ({
          network: a.network,
          usd: (all.slotOf(a.network) ?? []).reduce((sum, r) => sum + (own && r.viewOnly ? 0 : (r.usd ?? 0)), 0),
        }));
    // Where this phone can act, if there is such a network; a watched wallet has none.
    const own = worthOf(true);
    const worth = own.some((w) => w.usd > 0) ? own : worthOf(false);
    if (!worth.some((w) => w.usd > 0)) return;
    s.settled = true;
    const to = betterFront(front, worth);
    if (to) actOn(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rows stand for what slotOf reads
  }, [on, wallet, front, known, focused, tab, all.rows]);
  return null;
}
