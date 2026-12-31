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
import type {Address, Hex, PublicClient} from 'viem';
import {isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {activeAccount} from '@/core/account-mode';

/**
 * An EVM hash can be dropped from tracking once its nonce is spent and its receipt is repeatedly
 * absent. Its payment outcome is unknown unless a mined transaction identifies it.
 */
export type PendingStatus = 'pending' | 'confirmed' | 'failed' | 'dropped' | 'unresolved';

export type EvmSubmission = {from: Address; nonce: number; to: Address | null; input: Hex; value: string};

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
  /** Captured by hash while the RPC still knows the broadcast transaction. */
  evm?: EvmSubmission;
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
const MAX_TRACKING_AGE_MS = 24 * 60 * 60_000;
const REQUIRED_MISSES = 3;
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
  captureEvmSubmission: (hash: string, evm: EvmSubmission) => void;
  finishCheck: (hash: string, result: Exclude<PendingStatus, 'pending'> | 'unconfirmed', replacementHash?: string) => void;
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
  captureEvmSubmission: (hash, evm) => {
    const next = get().txs.map((t) => t.hash === hash && t.status === 'pending' ? {...t, evm} : t);
    save(next);
    set({txs: next});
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
      // Recheck recent legacy drops. A new nonce-based drop always has saved EVM metadata.
      .map((t): PendingTx => t.status === 'dropped' && !t.replacementHash && !t.evm &&
          !isTronNetwork(t.network) && now - t.submittedAt < MAX_TRACKING_AGE_MS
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

const watching = new Set<string>();
const pendingTx = (hash: Hex) => usePending.getState().txs.find((t) => t.hash === hash && t.status === 'pending');

async function watch(hash: Hex, network: Network) {
  if (watching.has(hash)) return;
  watching.add(hash);
  try {
    if (isTronNetwork(network)) await watchTron(hash, network);
    else await watchEvm(hash, network);
  } finally {
    watching.delete(hash);
  }
}

async function watchTron(hash: Hex, network: Network) {
  const client = publicClientFor(network);
  const until = Date.now() + FAST_POLL_WINDOW_MS;
  const dropAt = Date.now() + TRON_EXPIRY_MS;
  const {finishCheck} = usePending.getState();
  while (pendingTx(hash) && Date.now() < until) {
    try {
      const {status} = await client.getTransactionReceipt({hash});
      if (status === 'success' || status === 'reverted') {
        finishCheck(hash, status === 'success' ? 'confirmed' : 'failed');
        return;
      }
    } catch {
      // Wait for a receipt until the transaction expires.
    }
    if (Date.now() > dropAt) break;
    await new Promise((r) => setTimeout(r, Math.min(POLL_MS, Math.max(0, until - Date.now()))));
  }
  if (pendingTx(hash)) finishCheck(hash, 'dropped');
}

/** A successful RPC response containing null counts as a miss. Errors and invalid replies don't. */
async function readEvmReceipt(client: PublicClient, hash: Hex): Promise<'confirmed' | 'failed' | null | undefined> {
  try {
    const receipt = await client.request({method: 'eth_getTransactionReceipt', params: [hash]}, {dedupe: true});
    if (receipt === null) return null;
    if (receipt?.transactionHash?.toLowerCase() === hash.toLowerCase()) {
      if (receipt.status === '0x1') return 'confirmed';
      if (receipt.status === '0x0') return 'failed';
    }
  } catch {
    // An RPC failure says nothing about inclusion.
  }
  return undefined;
}

async function watchEvm(hash: Hex, network: Network) {
  const client = publicClientFor(network);
  const {captureEvmSubmission, finishCheck} = usePending.getState();
  let misses = 0;
  let checkedLatestBlock = false;
  let match: {hash: Hex; samePayment: boolean} | undefined;
  let wake: (() => void) | undefined;
  let resumed = false;
  let resumeRetries = 0;
  const sub = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      resumed = true;
      wake?.();
    }
  });

  try {
    for (let tx = pendingTx(hash); tx; tx = pendingTx(hash)) {
      const deadline = tx.submittedAt + MAX_TRACKING_AGE_MS;
      if (Date.now() >= deadline) {
        // The app may have slept through mining. Check once without starting another polling cycle.
        const result = await readEvmReceipt(client, hash);
        finishCheck(hash, result ?? 'unresolved');
        return;
      }
      const fastUntil = tx.submittedAt + FAST_POLL_WINDOW_MS;
      // Connectivity can lag behind the foreground event. Retry errors briefly at the normal cadence.
      if (resumed) resumeRetries = 2;
      let retrySoon = false;
      resumed = false;
      if (AppState.currentState === 'active') {
        const result = await readEvmReceipt(client, hash);
        if (result) {
          finishCheck(hash, result);
          return;
        }
        retrySoon = result === undefined && resumeRetries > 0;
        resumeRetries = retrySoon ? resumeRetries - 1 : 0;

        let evm = tx.evm;
        if (!evm) {
          const original = await client.getTransaction({hash}).catch(() => undefined);
          if (original?.hash?.toLowerCase() === hash.toLowerCase() && original.from &&
              Number.isSafeInteger(original.nonce) && original.value != null && original.input != null) {
            const {from, nonce, to, value, input} = original;
            evm = {from, nonce, to, value: value.toString(), input};
            captureEvmSubmission(hash, evm);
          }
        }

        if (result === null && evm && !match) {
          const count = await client.getTransactionCount({address: evm.from, blockTag: 'latest'}).catch(() => undefined);
          misses = count !== undefined && count > evm.nonce ? misses + 1 : 0;
          // One best-effort lookup after the nonce advances. A replacement mined between
          // polls can be older than this block, in which case the outcome stays unknown.
          if (misses > 0 && !checkedLatestBlock) {
            checkedLatestBlock = true;
            const {from, nonce, to, input, value} = evm;
            const block = await client.getBlock({blockTag: 'latest', includeTransactions: true}).catch(() => undefined);
            const mined = block?.transactions?.find((candidate) =>
              candidate.from?.toLowerCase() === from.toLowerCase() && candidate.nonce === nonce);
            if (mined?.hash && mined.input != null && mined.value != null) {
              const samePayment = mined.to?.toLowerCase() === to?.toLowerCase() &&
                mined.input === input && mined.value.toString() === value;
              match = {hash: mined.hash, samePayment};
            }
          }
        } else {
          misses = 0;
        }

        if (match && match.hash.toLowerCase() !== hash.toLowerCase()) {
          const minedResult = await readEvmReceipt(client, match.hash);
          if (minedResult) {
            finishCheck(hash, match.samePayment ? minedResult : 'dropped', match.hash);
            return;
          }
        }
        if (resumed) continue;
        if (!match && misses >= REQUIRED_MISSES) {
          finishCheck(hash, 'dropped');
          return;
        }
        if (!retrySoon && AppState.currentState === 'active' && Date.now() >= fastUntil && !tx.confirmationUnavailable) {
          finishCheck(hash, 'unconfirmed');
        }
      }

      const now = Date.now();
      let next = deadline;
      if (AppState.currentState === 'active') {
        next = now < fastUntil ? Math.min(now + POLL_MS, fastUntil) : now + (retrySoon ? POLL_MS : RECHECK_MS);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, Math.min(next, deadline) - now));
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wake = undefined;
    }
  } finally {
    sub.remove();
  }
}

/** Resume watching anything left pending from a previous run. Called once at startup. */
export function resumePending() {
  usePending.getState().prune();
  for (const t of usePending.getState().txs)
    if (t.status === 'pending') void watch(t.hash as `0x${string}`, t.network);
}


/** Record a submitted transaction, so the toast can follow it to a verdict. */
export function trackTx(hash: string, network: Network, title: string, evm?: EvmSubmission) {
  usePending.getState().add({hash, network, title, evm});
}



