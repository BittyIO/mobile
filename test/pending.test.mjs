import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setImmediate as flush} from 'node:timers/promises';
import ts from 'typescript';
import {createPublicClient, custom, HttpRequestError} from 'viem';
import {create} from 'zustand';

function compile(file) {
  return ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React},
  }).outputText;
}
const pendingJS = compile('../src/vault/pending.ts');
const toastJS = compile('../src/components/Toast.tsx');
const hash = '0x' + '1'.repeat(64);
const replacement = '0x' + '2'.repeat(64);
const blockHash = '0x' + '3'.repeat(64);
const from = '0x' + '4'.repeat(40);
const to = '0x' + '5'.repeat(40);
const blockNumber = '0x2a';
const tx = {hash, from, to, nonce: '0x7', value: '0x1', input: '0x', type: '0x2', maxFeePerGas: '0x10', blockHash, blockNumber, transactionIndex: '0x0'};
const repriced = {...tx, hash: replacement, maxFeePerGas: '0x20'};
const receipt = (transactionHash, status) => ({transactionHash, status, blockHash, blockNumber, logs: []});

// Exercise viem's real receipt and replacement handling. Only the RPC answers, clock and disk are local.
function tracker(t, readReceipt, {mined = tx, pendingAtLookup = false, saved = []} = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 1_000});
  const original = pendingAtLookup || mined.hash !== hash ? {...tx, blockHash: null, blockNumber: null, transactionIndex: null} : tx;
  const appState = {currentState: 'active'};
  const transport = custom({
    async request({method, params}) {
      switch (method) {
        case 'eth_getTransactionReceipt': return readReceipt(params[0]);
        case 'eth_getTransactionByHash': return original;
        case 'eth_getTransactionCount': return '0x8';
        case 'eth_blockNumber': return blockNumber;
        case 'eth_getBlockByNumber': return {number: blockNumber, hash: blockHash, transactions: [mined]};
        default: throw Error('Unexpected RPC method: ' + method);
      }
    },
  }, {retryCount: 0});
  const client = createPublicClient({transport});
  const disk = new Map([['txs', JSON.stringify(saved)]]);
  function load() {
    const mod = {};
    const toast = {};
    const modules = {
      zustand: {create},
      'react-native': {AppState: appState},
      'react-native-mmkv': {MMKV: class {getString(k) { return disk.get(k); } set(k, v) { disk.set(k, v); }}},
      '@/core/chain': {publicClientFor: () => client, isTronNetwork: () => false},
      '@/core/account-mode': {activeAccount: () => ({address: from})},
      '@/vault/pending': mod,
    };
    runInNewContext(pendingJS, {exports: mod, require: id => modules[id], Date, setTimeout});
    runInNewContext(toastJS, {exports: toast, require: id => modules[id] ?? {}});
    return {...mod, send: () => toast.showTx('Send ETH', 'mainnet').success(hash), notice: () => toast.useToasts.getState().items[0]};
  }
  return {...load(), reopen: load, appState};
}

test('after the polling deadline a payment stays pending, then confirms in the same active session', async t => {
  let available = false;
  let reads = 0;
  const app = tracker(t, () => {
    reads++;
    if (!available) throw new HttpRequestError({url: 'https://rpc.invalid', status: 503});
    return receipt(hash, '0x1');
  });
  app.send();
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'pending');
  t.mock.timers.tick(30 * 60_000);
  await flush();
  const [unresolved] = app.usePending.getState().txs;
  assert.equal(unresolved.status, 'pending');
  assert.equal(unresolved.confirmationUnavailable, true);
  assert.equal(app.notice().kind, 'unconfirmed');
  assert.equal(app.reopen().usePending.getState().txs[0].confirmationUnavailable, true);

  const pausedReads = reads;
  app.appState.currentState = 'background';
  available = true;
  t.mock.timers.tick(5 * 60_000);
  await flush();
  assert.equal(reads, pausedReads);
  app.appState.currentState = 'active';
  t.mock.timers.tick(5 * 60_000);
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'confirmed');
  assert.equal(app.notice().kind, 'success');
  assert.equal(app.notice().hash, hash);
});

test('a missing receipt for the original hash can still resolve to a revert on relaunch', async t => {
  let available = false;
  const app = tracker(t, () => available ? receipt(hash, '0x0') : null, {pendingAtLookup: true});
  app.trackTx(hash, 'mainnet', 'Send ETH');
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'pending');
  available = true;
  const reopened = app.reopen();
  reopened.resumePending();
  await flush();
  assert.equal(reopened.usePending.getState().txs[0].status, 'failed');
});

for (const [status, outcome, kind] of [['0x1', 'confirmed', 'success'], ['0x0', 'failed', 'error']]) {
  test(`a gas reprice with receipt ${status} is ${outcome} and links to the mined hash`, async t => {
    const app = tracker(t, id => id === replacement ? receipt(id, status) : null, {mined: repriced});
    app.send();
    await flush();
    const [payment] = app.usePending.getState().txs;
    assert.equal(payment.status, outcome);
    assert.equal(payment.hash, hash);
    assert.equal(app.notice().kind, kind);
    assert.equal(app.notice().hash, replacement);
  });
}

test('a legacy drop is rechecked and stays dropped once a mined replacement is identified', async t => {
  const app = tracker(t, hashRead => hashRead === replacement ? receipt(hashRead, '0x1') : null, {
    mined: {...repriced, value: '0x2'},
    saved: [{hash, network: 'mainnet', title: 'Send ETH', status: 'dropped', submittedAt: 500, settledAt: 900}],
  });
  app.resumePending();
  assert.equal(app.usePending.getState().txs[0].status, 'pending');
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'dropped');
  assert.equal(app.usePending.getState().txs[0].replacementHash, replacement);
  const reopened = app.reopen();
  reopened.resumePending();
  assert.equal(reopened.usePending.getState().txs[0].status, 'dropped');
});
