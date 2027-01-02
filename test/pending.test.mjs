import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {setImmediate as flush} from 'node:timers/promises';
import ts from 'typescript';
import {createPublicClient, custom, encodeFunctionData, erc20Abi, HttpRequestError} from 'viem';
import {create} from 'zustand';

function compile(file) {
  return ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React},
  }).outputText;
}
const pendingJS = compile('../src/vault/pending.ts');
const toastJS = compile('../src/components/Toast.tsx');
const directJS = compile('../src/vault/direct.ts');
const walletSendJS = compile('../src/wallet/send.ts');
const hash = '0x' + '1'.repeat(64);
const replacement = '0x' + '2'.repeat(64);
const blockHash = '0x' + '3'.repeat(64);
const from = '0x' + '4'.repeat(40);
const to = '0x' + '5'.repeat(40);
const blockNumber = '0x2a';
const tx = {hash, from, to, nonce: '0x7', value: '0x1', input: '0x', type: '0x2', maxFeePerGas: '0x10', blockHash, blockNumber, transactionIndex: '0x0'};
const repriced = {...tx, hash: replacement, maxFeePerGas: '0x20'};
const receipt = (transactionHash, status) => ({transactionHash, status, blockHash, blockNumber, logs: []});

const outage = () => new HttpRequestError({url: 'https://rpc.invalid', status: 503});
const POLL = 12_000;
const DAY = 24 * 60 * 60_000;

// Exercise the tracker with viem's real RPC client, a local transport and simulated app state.
function tracker(t, readReceipt, {mined = tx, readBlock, readOriginal, readNonce = () => '0x8', saved = []} = {}) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 1_000});
  const original = {...tx, blockHash: null, blockNumber: null, transactionIndex: null};
  const calls = [];
  const transport = custom({
    async request({method, params}) {
      calls.push([method, params]);
      switch (method) {
        case 'eth_getTransactionReceipt': return readReceipt(params[0]);
        case 'eth_getTransactionByHash': return readOriginal ? readOriginal() : original;
        case 'eth_getTransactionCount': return readNonce(params[1]);
        case 'eth_blockNumber': return '0x' + (42 + Math.floor((Date.now() - 1000) / 250)).toString(16);
        case 'eth_getBlockByNumber': return readBlock ? readBlock(params[0]) : {number: blockNumber, hash: blockHash, transactions: mined ? [mined] : []};
        case 'eth_getBalance': return '0x100000';
        case 'eth_sendRawTransaction': return hash;
        default: throw Error('Unexpected RPC method: ' + method);
      }
    },
  }, {retryCount: 0});
  const client = createPublicClient({transport});
  const disk = new Map([['txs', JSON.stringify(saved)]]);
  function load() {
    const mod = {};
    const toast = {};
    const listeners = new Set();
    const appState = {
      currentState: 'active',
      addEventListener(_event, listener) {
        listeners.add(listener);
        return {remove: () => listeners.delete(listener)};
      },
      moveTo(state) {
        this.currentState = state;
        for (const listener of listeners) listener(state);
      },
    };
    const modules = {
      zustand: {create},
      'react-native': {AppState: appState},
      'react-native-mmkv': {MMKV: class {getString(k) { return disk.get(k); } set(k, v) { disk.set(k, v); }}},
      '@/core/chain': {publicClientFor: () => client, isTronNetwork: () => false, CHAIN_ID: {mainnet: 1}},
      '@/core/account-mode': {activeAccount: () => ({address: from})},
      '@/vault/pending': mod,
    };
    runInNewContext(pendingJS, {exports: mod, require: id => modules[id], Date, setTimeout, clearTimeout});
    runInNewContext(toastJS, {exports: toast, require: id => modules[id] ?? {}});
    const send = () => toast.showTx('Send', 'mainnet').success(hash);
    async function sendFromWallet(account, asset) {
      const direct = {};
      const wallet = {};
      const walletModules = {...modules, viem: {encodeFunctionData, erc20Abi}, '@/vault/direct': direct};
      runInNewContext(directJS, {exports: direct, require: id => walletModules[id]});
      runInNewContext(walletSendJS, {exports: wallet, require: id => walletModules[id]});
      const plan = {gas: 21_000n, maxFeePerGas: 16n, maxPriorityFeePerGas: 1n, l1Fee: 0n, cost: 336_000n};
      const result = await wallet.sendWalletTransfer({network: 'mainnet', account, from, to, asset, amount: 1n, plan});
      toast.showTx('Send', 'mainnet').success(result.hash, result.evm);
    }
    return {...mod, appState, send, sendFromWallet, notice: () => toast.useToasts.getState().items[0]};
  }
  return {...load(), reopen: load, calls};
}

test('after the polling deadline a payment stays pending, then confirms in the same active session', async t => {
  let available = false;
  let reads = 0;
  const app = tracker(t, () => {
    reads++;
    if (!available) throw outage();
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
  app.appState.moveTo('background');
  available = true;
  t.mock.timers.tick(5 * 60_000);
  await flush();
  assert.equal(reads, pausedReads);
  app.appState.moveTo('active');
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'confirmed');
  assert.equal(app.notice().kind, 'success');
  assert.equal(app.notice().hash, hash);
});

test('a missing receipt for the original hash can still resolve to a revert on relaunch', async t => {
  let available = false;
  const app = tracker(t, () => available ? receipt(hash, '0x0') : null, {readNonce: () => '0x7'});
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

test('a reprice mined between fast-chain polls stays unknown when its hash cannot be found', async t => {
  const minedAt = 2_000;
  const height = 46;
  const minedReceipt = {...receipt(replacement, '0x1'), blockNumber: '0x2e'};
  const app = tracker(t, id => id === replacement && Date.now() >= minedAt ? minedReceipt : null, {
    readNonce: () => Date.now() >= minedAt ? '0x8' : '0x7',
    readBlock: (tag) => {
      const number = tag === 'latest' ? 42 + Math.floor((Date.now() - 1_000) / 250) : Number(tag);
      const hex = '0x' + number.toString(16);
      return {number: hex, hash: blockHash, transactions: number === height ? [{...repriced, blockNumber: hex}] : []};
    },
  });
  app.send();
  await flush();
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(POLL);
    await flush();
  }
  assert.equal(app.notice().kind, 'unknown');
  assert.equal(app.notice().hash, hash);
  assert.equal(app.usePending.getState().txs[0].replacementHash, undefined);
  assert.deepEqual(app.calls.filter(([method]) => method === 'eth_getBlockByNumber'), [
    ['eth_getBlockByNumber', ['latest', true]],
  ]);
  assert.equal(app.calls.some(([method, params]) => method === 'eth_getTransactionReceipt' && params[0] === replacement), false);
});

test('a wallet send persists the signed transaction details when reads fail after broadcast', async t => {
  let receiptUnavailable = true;
  const token = '0x' + '6'.repeat(40);
  const app = tracker(t, () => {
    if (receiptUnavailable) throw outage();
    return null;
  }, {
    readOriginal: () => { throw outage(); },
    readNonce: (tag) => tag === 'pending' ? '0x7' : '0x8',
    mined: null,
  });
  let signed;
  await app.sendFromWallet({address: from, async signTransaction(details) {
    signed = details;
    return '0x1234';
  }}, {address: token, symbol: 'TEST', decimals: 18});
  await flush();
  const reopened = app.reopen();
  const [saved] = reopened.usePending.getState().txs;
  assert.equal(saved.status, 'pending');
  assert.deepEqual({...saved.evm}, {from, nonce: signed.nonce, to: signed.to, input: signed.data, value: String(signed.value)});
  assert.equal(signed.to, token);
  assert.equal(signed.nonce, 7);
  assert.equal(signed.value, 0n);
  assert.equal(app.calls.some(([method]) => method === 'eth_getTransactionByHash'), false);

  app.appState.moveTo('background');
  receiptUnavailable = false;
  reopened.resumePending();
  await flush();
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(POLL);
    await flush();
  }
  assert.equal(reopened.usePending.getState().txs[0].status, 'dropped');
  assert.equal(app.calls.some(([method, params]) => method === 'eth_getTransactionCount' && params[0].toLowerCase() === from && params[1] === 'latest'), true);
  assert.equal(app.calls.some(([method]) => method === 'eth_getTransactionByHash'), false);
});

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

test('a saved sender and nonce can settle a forgotten hash after three explicit misses', async t => {
  let response = null;
  let known = true;
  let nonce = '0x7';
  const app = tracker(t, () => {
    if (response === 'error') throw outage();
    return response;
  }, {mined: null, readOriginal: () => known ? tx : null, readNonce: () => nonce});
  app.send();
  await flush();
  const [saved] = app.reopen().usePending.getState().txs;
  assert.equal(saved.evm?.from, from);
  assert.equal(saved.evm?.nonce, 7);
  app.appState.moveTo('background');
  known = false;
  nonce = '0x8';
  const reopened = app.reopen();
  reopened.resumePending();
  await flush(); // First clean miss.
  response = 'error';
  t.mock.timers.tick(POLL);
  await flush(); // A 503 breaks the streak.
  response = null;
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(POLL);
    await flush();
    assert.equal(reopened.usePending.getState().txs[0].status, 'pending');
  }
  t.mock.timers.tick(POLL);
  await flush();
  assert.equal(reopened.usePending.getState().txs[0].status, 'dropped');
  assert.equal(reopened.usePending.getState().txs[0].replacementHash, undefined);
  const again = app.reopen();
  again.resumePending();
  assert.equal(again.usePending.getState().txs[0].status, 'dropped');
  assert.ok(app.calls.filter(([method]) => method === 'eth_getBlockByNumber').length <= 1);
});

test('fast-chain polling does not scan blocks or report failure from an advanced nonce', async t => {
  let nonce = '0x7';
  const app = tracker(t, () => null, {mined: null, readNonce: () => nonce});
  app.send();
  await flush();
  for (let i = 0; i < 10; i++) {
    t.mock.timers.tick(POLL);
    await flush();
  }
  assert.equal(app.usePending.getState().txs[0].status, 'pending');
  assert.equal(app.calls.filter(([method]) => method === 'eth_getBlockByNumber').length, 0);

  nonce = '0x8';
  for (let i = 0; i < 3; i++) {
    t.mock.timers.tick(POLL);
    await flush();
  }
  assert.equal(app.calls.filter(([method]) => method === 'eth_getBlockByNumber').length, 1);
  assert.equal(app.notice().kind, 'unknown');
  assert.equal(app.notice().hash, hash);
});

test('foreground checks the receipt before showing confirmation unavailable after suspension', async t => {
  let available = false;
  const app = tracker(t, id => {
    if (!available) throw outage();
    return receipt(id, '0x1');
  });
  const shown = [];
  app.usePending.subscribe(state => shown.push(state.txs[0]?.confirmationUnavailable));
  app.send();
  await flush();
  app.appState.moveTo('background');
  t.mock.timers.setTime(1_000 + 31 * 60_000);
  t.mock.timers.tick(0);
  await flush();
  available = true;
  app.appState.moveTo('active');
  await flush();
  assert.equal(app.notice().kind, 'success');
  assert.equal(shown.includes(true), false);
});

test('a foreground RPC outage gets two short retries before slow polling resumes', async t => {
  const app = tracker(t, () => { throw outage(); });
  app.send();
  await flush();
  app.appState.moveTo('background');
  t.mock.timers.setTime(1_000 + 31 * 60_000);
  app.appState.moveTo('active');
  await flush();
  const reads = () => app.calls.filter(([method]) => method === 'eth_getTransactionReceipt').length;
  assert.equal(reads(), 2);
  assert.equal(app.notice().kind, 'pending');
  t.mock.timers.tick(POLL);
  await flush();
  assert.equal(reads(), 3);
  assert.equal(app.notice().kind, 'pending');
  t.mock.timers.tick(POLL);
  await flush();
  assert.equal(reads(), 4);
  assert.equal(app.notice().kind, 'unconfirmed');
  t.mock.timers.tick(5 * 60_000 - 1);
  await flush();
  assert.equal(reads(), 4);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(reads(), 5);
});

test('after a day away the last receipt check settles a mined payment before tracking stops', async t => {
  const app = tracker(t, () => Date.now() >= DAY ? receipt(hash, '0x1') : null, {readNonce: () => '0x7'});
  app.send();
  await flush();
  app.appState.moveTo('background');
  t.mock.timers.setTime(1_000 + DAY + POLL);
  app.appState.moveTo('active');
  await flush();
  assert.equal(app.notice().kind, 'success');
  assert.equal(app.calls.filter(([method]) => method === 'eth_getTransactionReceipt').length, 2);
});

test('old pending payments get one final receipt check and old legacy drops stay out of the polling queue', async t => {
  const common = {network: 'mainnet', title: 'Send ETH', submittedAt: 1_000};
  const nearingDeadline = '0x' + '9'.repeat(64);
  const app = tracker(t, id => {
    if (id === hash) return receipt(hash, '0x0');
    throw outage();
  }, {saved: [
    {...common, hash, status: 'pending'},
    {...common, hash: replacement, status: 'dropped'},
    {...common, hash: nearingDeadline, submittedAt: 16_000, status: 'pending'},
  ]});
  t.mock.timers.setTime(1_000 + DAY);
  app.resumePending();
  await flush();
  assert.equal(app.usePending.getState().txs[0].status, 'failed');
  assert.equal(app.usePending.getState().txs[1].status, 'dropped');
  assert.equal(app.usePending.getState().txs[2].status, 'pending');
  const reads = () => app.calls.filter(([method]) => method === 'eth_getTransactionReceipt').map(([, params]) => params[0]);
  assert.deepEqual(reads(), [hash, nearingDeadline]);

  const beforeExpiry = app.calls.length;
  t.mock.timers.tick(15_000);
  await flush();
  assert.equal(app.usePending.getState().txs[2].status, 'unresolved');
  app.reopen().resumePending();
  await flush();
  assert.deepEqual(reads(), [hash, nearingDeadline, nearingDeadline]);
  assert.equal(app.calls.length, beforeExpiry + 1);
});
