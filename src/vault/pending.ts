/**
 * Transactions this device has submitted and the chain has not confirmed yet.
 *
 * The history feed comes from the indexer, which only knows MINED transactions, so a just-submitted
 * one has nowhere to appear. This store is that missing piece: every relayed write records itself
 * here, a poller watches each for a receipt, and the submission toast follows its status.
 *
 * It is persisted, because a relayed transaction outlives the screen that sent it — and the app.
 *
 * It is also the only record of a FAILED one. The history feed is built from ERC-20 Transfer logs,
 * and a reverted transaction emits none, so a trade that failed can never appear there; the history
 * screen reads the failures from here instead. See {FAILED_LINGER_MS}.
 */
import {create} from 'zustand';
import {AppState} from 'react-native';
import {MMKV} from 'react-native-mmkv';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {activeAccount} from '@/core/account-mode';

/**
 * A mined EVM replacement with a different intent or an expired Tron submission is `dropped`.
 * A gas-only reprice keeps the payment's intent and takes the mined receipt's outcome.
 */
export type PendingStatus = 'pending' | 'confirmed' | 'failed' | 'dropped';



export type PendingTx = {
  hash: string;
  network: Network;
  /** What the user did, in their words: "Deposit 100 USDC". */
  title: string;
  submittedAt: number;
  status: PendingStatus;
  /** The fast polling window elapsed. The outcome is still checked while the app is active. */
  confirmationUnavailable?: boolean;
  /** Mined hash when this EVM submission was repriced or replaced. */
  replacementHash?: string;
  /** When it stopped being pending; the row lingers briefly after that. */
  settledAt?: number;
  error?: string;
  /**
   * WHICH vault this was for, lowercased.
   *
   * One device can hold several vaults, and the lists that read these records are all per-vault —
   * so without this a failure on vault 1 appeared in vault 2's order history and its transaction
   * feed, with its amounts and its asset, as if that vault had tried it. The network alone was
   * never enough to say whose a record was.
   *
   * Absent on a record written before this field, which is shown everywhere rather than hidden
   * from the vault it belongs to.
   */
  vault?: string;
  /**
   * What sort of write this was, for a list that only wants one sort.
   *
   * Separate from {trade} on purpose. The order history needs to know "was this an order" even
   * when it cannot draw one, and requiring the legs is what left a failure sitting in the
   * transaction history with no matching row on the order page.
   *
   * Every write sets it, including the ones that are NOT trades — that is the point. Absent means
   * a record written before this field existed, which is the one case nothing can classify, and
   * the order history chooses to show those rather than lose them. Were `other` left unset, every
   * failed deposit would be an unknown for ever and would turn up there too.
   */
  kind?: 'trade' | 'other';
};

/**
 * How long a CONFIRMED row is kept.
 *
 * Only long enough to be watched: it is what resolves a toast to Confirmed and what tells the
 * balances to re-read. A minute and a half past settlement covers the indexer's lag and a relaunch
 * mid-flight, and once the operation is in the ordinary history nothing needs it here.
 */
const LINGER_MS = 90_000;
/**
 * How long a FAILED or DROPPED row is kept. A week.
 *
 * Far longer than a confirmed one, because a failure is the one outcome the history CANNOT show. The
 * feed behind it is built from ERC-20 Transfer logs, and a reverted transaction moves nothing and
 * emits no logs — so a market trade that failed left no trace at all: the toast said so and then
 * went away, and the history it sent the user to had never heard of it.
 *
 * So this store is where a failure lives, and the history screen reads it. A week is long enough to
 * come back and find out why; the row can also be cleared by hand before then. See {clear}.
 */
const FAILED_LINGER_MS = 7 * 24 * 60 * 60_000;
/** Gap between receipt checks while a transaction is in flight. */
const POLL_MS = 12_000;
/** After the fast polling window, check unresolved EVM payments less often and only in the foreground. */
const FAST_POLL_WINDOW_MS = 30 * 60_000;
const RECHECK_MS = 5 * 60_000;
/** A ceiling regardless, so a long session cannot grow the list without bound. */
const MAX_ROWS = 50;

const store = new MMKV({id: 'bitty.pending'});
const KEY = 'txs';

const load = (): PendingTx[] => {
  try {
    return JSON.parse(store.getString(KEY) ?? '[]') as PendingTx[];
  } catch {
    return [];
  }
};
const save = (txs: PendingTx[]) => store.set(KEY, JSON.stringify(txs));



type State = {
  txs: PendingTx[];
  add: (tx: Omit<PendingTx, 'submittedAt' | 'status'>) => void;
  finishCheck: (hash: string, result: 'confirmed' | 'failed' | 'dropped' | 'unconfirmed', replacementHash?: string) => void;
  /** Dismiss one row for good — the ✕ on a failed row in the history. */
  clear: (hash: string) => void;
  prune: () => void;
};

export const usePending = create<State>((set, get) => ({
  txs: load(),
  add: (tx) => {
    /**
     * Stamped with the vault in front, here rather than at each of the twenty-odd call sites.
     *
     * Every one of them is a write to the vault the user is looking at — that is what makes it
     * derivable, and what makes asking each caller to pass it both tedious and a thing one of them
     * would eventually get wrong. Read at RECORD time, so switching vaults afterwards cannot
     * change whose a record is.
     */
    // The ACCOUNT in front (core/account-mode): the vault, or in wallet mode the wallet — a wallet's
    // send must not be listed in its vault's feeds.
    const vault = activeAccount(tx.network).address?.toLowerCase();
    const next = [
      {...tx, vault: tx.vault ?? vault, submittedAt: Date.now(), status: 'pending' as const},
      ...get().txs.filter((t) => t.hash !== tx.hash),
    ];
    save(next);
    set({txs: next});
    void watch(tx.hash as `0x${string}`, tx.network);
  },
  finishCheck: (hash, result, replacementHash) => {
    const patch = result === 'unconfirmed'
      ? {confirmationUnavailable: true}
      : {status: result, settledAt: Date.now(), confirmationUnavailable: undefined, replacementHash};
    const next = get().txs.map((t) => (t.hash === hash && t.status === 'pending' ? {...t, ...patch} : t));
    save(next);
    set({txs: next});
  },
  clear: (hash) => {
    const next = get().txs.filter((t) => t.hash !== hash);
    save(next);
    set({txs: next});
  },
  prune: () => {
    const now = Date.now();
    const current = get().txs;
    // In flight, or settled recently enough to still matter. A failure matters for far longer than
    // a success: the success turns up in the ordinary history and the failure never does.
    const next = current
      .filter((t) => {
        if (t.status === 'pending') return true;
        const age = now - (t.settledAt ?? t.submittedAt);
        return age < (t.status === 'confirmed' ? LINGER_MS : FAILED_LINGER_MS);
      })
      .slice(0, MAX_ROWS)
      // Older builds marked EVM transactions dropped on an RPC error or timeout.
      .map((t): PendingTx => t.status === 'dropped' && !t.replacementHash && !isTronNetwork(t.network)
        ? {...t, status: 'pending', settledAt: undefined}
        : t);
    if (next.length !== current.length || next.some((t, index) => t !== current[index])) {
      save(next);
      set({txs: next});
    }
  },
}));


/** A Tron transaction expires a minute after its reference block; with time to land and be read. */
const TRON_EXPIRY_MS = 3 * 60_000;

async function watch(hash: `0x${string}`, network: Network) {
  const client = publicClientFor(network);
  const originalHash = hash.toLowerCase();
  const until = Date.now() + FAST_POLL_WINDOW_MS;
  const tronDropAt = isTronNetwork(network) ? Date.now() + TRON_EXPIRY_MS : null;
  const {finishCheck} = usePending.getState();
  let nextCheck = 0;

  for (;;) {
    const delay = nextCheck - Date.now();
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const tx = usePending.getState().txs.find((t) => t.hash === hash);
    if (tx?.status !== 'pending') return;
    const remaining = until - Date.now();
    const slow = remaining <= 0;
    if (slow) {
      if (tronDropAt !== null) {
        finishCheck(hash, 'dropped');
        return;
      }
      nextCheck = Date.now() + RECHECK_MS;
      if (!tx.confirmationUnavailable) {
        finishCheck(hash, 'unconfirmed');
        continue;
      }
      if (AppState.currentState !== 'active') continue;
    }

    try {
      let replacementHash: string | undefined;
      let repriced = false;
      const receipt = tronDropAt === null
        ? await client.waitForTransactionReceipt({
            hash, pollingInterval: slow ? RECHECK_MS : POLL_MS, timeout: slow ? RECHECK_MS : remaining,
            onReplaced: ({transaction, reason}) => {
              replacementHash = transaction.hash.toLowerCase();
              repriced = reason === 'repriced';
            },
          })
        : await client.getTransactionReceipt({hash});
      const minedHash = receipt.transactionHash?.toLowerCase();
      const replacement = minedHash !== originalHash && minedHash === replacementHash ? replacementHash : undefined;
      if (replacement && !repriced) {
        finishCheck(hash, 'dropped', replacement);
        return;
      }
      if (tronDropAt !== null || minedHash === originalHash || replacement) {
        if (receipt.status === 'success' || receipt.status === 'reverted') {
          finishCheck(hash, receipt.status === 'success' ? 'confirmed' : 'failed', replacement);
          return;
        }
      }
    } catch {
      // A missing receipt or an RPC failure leaves the outcome open.
    }

    if (tronDropAt !== null && Date.now() > tronDropAt) {
      finishCheck(hash, 'dropped');
      return;
    }
    if (!slow) nextCheck = Math.min(Date.now() + POLL_MS, until);
  }
}

/** Resume watching anything left pending from a previous run. Called once at startup. */
export function resumePending() {
  usePending.getState().prune();
  for (const t of usePending.getState().txs)
    if (t.status === 'pending') void watch(t.hash as `0x${string}`, t.network);
}


/** Record a submitted transaction, so the toast can follow it to a verdict. */
export function trackTx(hash: string, network: Network, title: string) {
  usePending.getState().add({hash, network, title});
}



