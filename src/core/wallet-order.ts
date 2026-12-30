import {create} from 'zustand';
import {getPref, setPref} from '@/core/prefs';

/** The order of Choose wallet, by the wallets' ids (core/group-rule), once one was moved. It names none: "Wallet 2" stays that wherever it is put. */
const KEY = 'wallets.order';

function load(): string[] {
  try {
    const kept: unknown = JSON.parse(getPref(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** `ids` as they were put; one not placed yet comes after them, in the order it was given. */
export function inOrder(ids: string[], kept: string[]): string[] {
  const placed = kept.filter((id, i) => ids.includes(id) && kept.indexOf(id) === i);
  return [...placed, ...ids.filter((id) => !placed.includes(id))];
}

export const useWalletOrder = create<{order: string[]; set: (shown: string[]) => void}>((set, get) => ({
  order: load(),
  set: (shown) => {
    // One not on show now (its accounts hidden) is still known, after the rest.
    const order = [...shown, ...get().order.filter((id) => !shown.includes(id))];
    setPref(KEY, JSON.stringify(order));
    set({order});
  },
}));

/** Only `ids` keep a place: a wallet gone from the phone has none. */
export function keepOrderOf(ids: string[]): void {
  const {order} = useWalletOrder.getState();
  const next = order.filter((id) => ids.includes(id));
  if (next.length === order.length) return;
  setPref(KEY, JSON.stringify(next));
  useWalletOrder.setState({order: next});
}

/** `shown` in the order they were put in, with the rest of `all` where each was: the wallet in front is not in the list that is dragged. */
export function backIn(shown: string[], all: string[]): string[] {
  const next = [...shown];
  all.forEach((id, i) => {
    if (!shown.includes(id)) next.splice(i, 0, id);
  });
  return next;
}
