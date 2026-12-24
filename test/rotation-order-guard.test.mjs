import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const viem = require('viem');
const vault = '0x0000000000000000000000000000000000000001';
const owner = '0x0000000000000000000000000000000000000002';
const next = '0x0000000000000000000000000000000000000003';
const adapterA = '0x0000000000000000000000000000000000000011';
const adapterB = '0x0000000000000000000000000000000000000012';
const cloneA = '0x0000000000000000000000000000000000000021';
const cloneB = '0x0000000000000000000000000000000000000022';

function moduleFrom(file, modules) {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (id) => {
      if (!(id in modules)) throw new Error(`Unexpected import: ${id}`);
      return modules[id];
    },
  });
  return exports;
}

const response = (body, status = 200) => ({ok: status >= 200 && status < 300, status, json: async () => body});
const order = (status, i, signingScheme) => ({
  uid: `0x${String(i).padStart(112, '0')}`,
  kind: 'sell',
  sellToken: owner,
  buyToken: vault,
  sellAmount: '1',
  buyAmount: '1',
  validTo: 4_000_000_000,
  status,
  ...(signingScheme ? {signingScheme} : {}),
});

function setup({cow = () => response([]), twap = () => response({data: []}), ux = () => response({orders: []}), network = 'mainnet', cloneCancellation = null, cloneLookupFails = false} = {}) {
  const cowCalls = [];
  const twapCalls = [];
  const usedKeys = [];
  const apiFetch = (url) => {
    if (url.includes('/account/')) {
      cowCalls.push(url);
      return cow(url);
    }
    if (url.includes('/vaults/twap/')) {
      twapCalls.push(url);
      return twap(url);
    }
    if (url.includes('/uniswapx/orders')) return ux(url);
    throw new Error(`Unexpected URL: ${url}`);
  };
  const chain = {apiFetch, apiUrl: (path) => path, publicClientFor: () => client};
  const uniswapx = moduleFrom('vault/uniswapx.ts', {
    viem,
    '@/core/chain': chain,
    '@/core/cow': {},
    '@/core/protocols': {retiredAdapterByName: (n) => n === 'robinhood' ? owner : null},
    '@/core/guard-catalog': {},
    './capabilities': {},
    '@/core/assets': {},
  });
  const limit = moduleFrom('vault/limit.ts', {
    viem,
    '@/core/chain': chain,
    '@/core/cow': {cowSupported: () => network !== 'tron', cowApiBase: () => 'https://cow.test/api/v1'},
    '@/core/abi': {},
    '@/core/protocols': {
      intentAdapters: () => cloneCancellation ? [adapterA, adapterB] : [],
      adapterByName: (_network, name) => {
        assert.equal(name, 'CoW Swap');
        return adapterA;
      },
    },
    '@/core/assets': {},
    './relay': {},
    './trade-setup': {},
    './manage': {},
    './uniswapx': uniswapx,
  });
  const twaps = moduleFrom('vault/twap.ts', {
    viem,
    '@/core/chain': chain,
    '@/core/cow': {},
    '@/core/abi': {},
    '@/core/assets': {},
    './relay': {},
    '@/i18n': {},
    '@/core/language-store': {},
  });
  const client = {
    readContract: async ({functionName, address, args}) => {
      if (functionName === 'trustedForwarder') return owner;
      if (functionName === 'getClone') {
        assert.equal(args[0], adapterA);
        if (cloneLookupFails) throw new Error('clone lookup failed');
        return cloneA;
      }
      if (functionName === 'isOrderCancelled') {
        const value = cloneCancellation?.[address === cloneA ? 0 : 1];
        if (value === 'error') throw new Error('cancellation read failed');
        return value ?? false;
      }
      return 0n;
    },
    getTransactionCount: async () => 0,
    getCode: async () => undefined,
    multicall: async ({contracts}) => contracts.map(({functionName, address}, i) => {
      if (functionName === 'getClone') return {status: 'success', result: i === 0 ? cloneA : cloneB};
      if (functionName === 'isOrderCancelled') {
        const value = cloneCancellation?.[address === cloneA ? 0 : 1];
        return value === 'error' ? {status: 'failure', error: new Error('cancellation read failed')} : {status: 'success', result: value ?? false};
      }
      throw new Error(`Unexpected contract read: ${functionName}`);
    }),
  };
  const account = {address: owner, signTypedData() {}, signTransaction() {}, sign() {}, signMessage() {}};
  const rotation = moduleFrom('wallet/rotation.ts', {
    '@/core/chain': chain,
    '@/core/network-store': {NETWORKS: [network]},
    '@/core/abi': {},
    './keyring': {accountAt: () => account, oneTimeKeys: () => () => ({address: next})},
    '@/core/predict-vault': {predictVaultAddressOn: () => vault},
    '@/core/language-store': {},
    '@/i18n': {},
    './rotation-store': {
      rotationOn: () => true,
      nextKeyOf: () => 0,
      bumpNextKey: (...args) => usedKeys.push(args),
      rememberKeys() {},
      wasUsed: () => false,
    },
    '@/vault/owned-vaults': {vaultOwnerOf: async () => owner, fetchOwnedVaults: async () => ({owned: [], pending: [], queued: []})},
    '@/vault/risk': {getPendingChanges: async () => [], getLockLevel: async () => 0},
    '@/vault/limit': limit,
    '@/core/cow': {cowSupported: () => network !== 'tron'},
    '@/vault/twap': twaps,
    '@/vault/uniswapx': uniswapx,
  });
  return {
    check: () => rotation.hasOpenOrders(vault, network),
    plan: async () => (await rotation.vaultSigner({root: {}, index: 0, network, vault})).rotation,
    displayRecent: () => limit.fetchRecentOrders(vault, network),
    cowCalls,
    twapCalls,
    usedKeys,
  };
}

test('HTTP 503 from CoW leaves rotation unreachable', async () => {
  const s = setup({cow: () => response(null, 503)});
  await assert.rejects(s.check());
  assert.equal((await s.plan()).held, 'unreachable');
  assert.equal(s.usedKeys.length, 0);
});

test('a rejected CoW request leaves rotation unreachable', async () => {
  const s = setup({cow: async () => {throw new Error('network down');}});
  await assert.rejects(s.check());
  assert.equal((await s.plan()).held, 'unreachable');
});

test('a failed later CoW page cannot be treated as the end', async () => {
  const closed = Array.from({length: 1000}, (_, i) => order('fulfilled', i));
  const s = setup({cow: (url) => response(url.includes('offset=1000') ? null : closed, url.includes('offset=1000') ? 503 : 200)});
  await assert.rejects(s.check());
  assert.equal((await s.plan()).held, 'unreachable');
  assert.equal(s.cowCalls[0].includes('limit=1000'), true);
  assert.equal(s.cowCalls.some((url) => url.includes('offset=1000')), true);
});

test('an open CoW order after 1000 closed orders holds rotation', async () => {
  const orders = [...Array.from({length: 1000}, (_, i) => order('fulfilled', i)), order('open', 1000)];
  const s = setup({cow: (url) => {
    const params = new URL(url).searchParams;
    const offset = Number(params.get('offset') ?? 0);
    return response(orders.slice(offset, offset + Number(params.get('limit'))));
  }});
  assert.equal(await s.check(), true);
  assert.equal((await s.plan()).held, 'orders');
  assert.equal(s.cowCalls[0].includes('limit=1000'), true);
  assert.equal(s.cowCalls.some((url) => url.includes('offset=1000')), true);
});

test('a known open CoW order holds rotation', async () => {
  const s = setup({cow: () => response([order('open', 0)])});
  assert.equal(await s.check(), true);
  assert.equal((await s.plan()).held, 'orders');
});

test('cancellation on a different intent clone does not clear an open CoW order', async () => {
  const s = setup({cow: () => response([order('open', 0)]), cloneCancellation: [false, true]});
  assert.equal((await s.displayRecent())[0].status, 'cancelled');
  assert.equal(await s.check(), true);
  assert.equal((await s.plan()).held, 'orders');
});

test('cancellation on the CoW adapter clone clears its open order for rotation', async () => {
  const s = setup({cow: () => response([order('open', 0)]), cloneCancellation: [true, false]});
  assert.equal(await s.check(), false);
  assert.equal((await s.plan()).to, next);
});

test('a failed CoW clone cancellation read keeps rotation held', async () => {
  const s = setup({cow: () => response([order('open', 0)]), cloneCancellation: ['error', false]});
  await assert.rejects(s.check());
  assert.equal((await s.plan()).held, 'unreachable');
});

test('a failed CoW clone lookup keeps rotation held', async () => {
  const s = setup({cow: () => response([order('open', 0)]), cloneLookupFails: true});
  await assert.rejects(s.check());
  assert.equal((await s.plan()).held, 'unreachable');
});

test('a completed TWAP does not hold key rotation', async () => {
  const s = setup({twap: () => response({data: [{appData: '0x1234', status: 'done'}]})});
  assert.equal(await s.check(), false);
  assert.equal((await s.plan()).to, next);

  const active = setup({twap: () => response({data: [{appData: '0x1234', status: 'active'}]})});
  assert.equal(await active.check(), true);
  assert.equal((await active.plan()).held, 'orders');
});

test('unsigned CoW presign requests do not hold rotation', async () => {
  const ignored = setup({cow: () => response([order('presignaturePending', 0, 'presign')])});
  assert.equal(await ignored.check(), false);
  assert.equal((await ignored.plan()).to, next);

  const other = setup({cow: () => response([order('presignaturePending', 0, 'eip1271')])});
  assert.equal(await other.check(), true);
  assert.equal((await other.plan()).held, 'orders');
});

test('unknown order and schedule statuses cannot prove the sources are empty', async () => {
  const cow = setup({cow: () => response([order('unexpected', 0)])});
  assert.equal(await cow.check(), true);
  assert.equal((await cow.plan()).held, 'orders');

  const twap = setup({twap: () => response({data: [{appData: '0x1234', status: 'unexpected'}]})});
  assert.equal(await twap.check(), true);
  assert.equal((await twap.plan()).held, 'orders');
});

test('failed and malformed Bitty order responses leave rotation unreachable', async () => {
  for (const variant of [
    {twap: () => response(null, 503)},
    {twap: async () => {throw new Error('network down');}},
    {twap: () => response({})},
    {twap: () => response({data: [null]})},
    {twap: () => response({data: [{status: 'finished'}]})},
    {ux: () => response(null, 503), network: 'robinhood'},
    {ux: async () => {throw new Error('network down');}, network: 'robinhood'},
    {ux: () => response({}), network: 'robinhood'},
    {ux: () => response({orders: [{status: 'open'}]}), network: 'robinhood'},
    {ux: () => response({orders: [{status: 'filled', uid: ''}]}), network: 'robinhood'},
  ]) {
    const s = setup(variant);
    await assert.rejects(s.check());
    assert.equal((await s.plan()).held, 'unreachable');
  }
});

test('a malformed CoW page leaves rotation unreachable', async () => {
  for (const body of [{orders: []}, [{status: 'fulfilled', uid: ''}]]) {
    const s = setup({cow: () => response(body)});
    await assert.rejects(s.check());
    assert.equal((await s.plan()).held, 'unreachable');
  }
});

test('a held rotation blocks manual transfer without relaying', async () => {
  const s = setup({cow: () => response(null, 503)});
  const relays = [];
  const ownership = moduleFrom('vault/ownership.ts', {
    '@/core/abi': {VAULT_OWNERSHIP_ABI: []},
    './relay': {relayVaultWrite: async (args) => {relays.push(args); return {hash: '0x1234'};}},
    '@/i18n': {translate: (_language, key) => key},
    '@/core/language-store': {useLanguage: {getState: () => ({language: 'en'})}},
  });
  await assert.rejects(
    ownership.handOverToFreshKey({account: {rotation: await s.plan()}, vault, network: 'mainnet', stableCoin: owner}),
    /held_unreachable/,
  );
  assert.equal(relays.length, 0);
});

test('an ordinary write keeps its calldata when rotation is held', async () => {
  const s = setup({cow: () => response(null, 503)});
  const modules = new Proxy({
    viem,
    'react-native': {},
    '@/core/chain': {publicClientFor: () => {throw new Error('A held handover must not read RPC here');}},
    '@/core/abi': {},
  }, {get: (values, id) => id in values ? values[id] : {}});
  const source = readFileSync(new URL('../src/vault/relay.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const exports = {};
  runInNewContext(`${compiled}\nexports.testWithHandover = withHandover;`, {exports, require: (id) => modules[id]});
  const write = {account: {address: owner, rotation: await s.plan()}, network: 'mainnet', vault, data: '0x1234'};
  const result = await exports.testWithHandover(write);
  assert.equal(result, write);
  assert.equal(result.data, '0x1234');
});

test('genuinely empty successful responses permit rotation', async () => {
  const s = setup({network: 'robinhood'});
  assert.equal(await s.check(), false);
  assert.equal((await s.plan()).to, next);
});

test('networks without CoW do not require a TWAP service', async () => {
  const s = setup({network: 'tron', twap: () => response(null, 503)});
  assert.equal(await s.check(), false);
  assert.equal((await s.plan()).to, next);
  assert.equal(s.cowCalls.length, 0);
  assert.equal(s.twapCalls.length, 0);
});
