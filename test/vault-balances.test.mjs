import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/vault/read.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
}).outputText;
const assets = [
  {symbol: 'USDC', address: '0x0000000000000000000000000000000000000001', decimals: 6, kind: 'stable'},
  {symbol: 'WETH', address: '0x0000000000000000000000000000000000000002', decimals: 18, kind: 'token'},
];
const vault = '0x0000000000000000000000000000000000000003';

// Run the production reader with a controlled RPC client. Its app imports use the React Native
// alias, so the existing Node test runner cannot load the module directly.
function readerModule(client) {
  const exports = {};
  const modules = {
    viem: require('viem'),
    '@/core/chain': {publicClientFor: () => client, NATIVE: {mainnet: {symbol: 'ETH', decimals: 18, wrapped: 'WETH'}}},
    '@/core/predict-vault': {predictVaultAddressOn: () => vault},
    '@/core/assets': {ASSETS: {mainnet: assets}},
    '@/core/asset-catalog': {currentCatalog: () => []},
  };
  runInNewContext(compiled, {
    exports,
    require: (id) => {
      if (!(id in modules)) throw new Error('Unexpected import: ' + id);
      return modules[id];
    },
  });
  return exports;
}
const reader = (client) => readerModule(client).readVaultBalances;

test('total RPC failure is not reported as a zero-balance wallet', async () => {
  const failed = async () => { throw new Error('RPC unavailable'); };
  const individualReads = [];
  const read = reader({
    getBalance: async () => 0n,
    multicall: failed,
    readContract: async ({address}) => {
      individualReads.push(address);
      return failed();
    },
  });
  await assert.rejects(read(vault, 'mainnet'), /RPC unavailable/);
  assert.deepEqual(individualReads, assets.map((asset) => asset.address));
});

test('a failed native balance read is not replaced with zero', async () => {
  const read = reader({
    getBalance: async () => { throw new Error('native balance unavailable'); },
    multicall: async () => assets.map(() => ({status: 'success', result: 0n})),
    readContract: async () => 0n,
  });
  await assert.rejects(read(vault, 'mainnet'), /native balance unavailable/);
});

test('a rejected multicall falls back to successful individual token reads', async () => {
  const individualReads = [];
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => { throw new Error('multicall unavailable'); },
    readContract: async ({address}) => {
      individualReads.push(address);
      return address === assets[0].address ? 12_500_000n : 9_000_000_000_000_000_000n;
    },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.formatted), ['12.5', '9']);
  assert.deepEqual(individualReads, assets.map((asset) => asset.address));
});

test('a failed token subcall is retried without discarding successful subcalls', async () => {
  const individualReads = [];
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => [{status: 'success', result: 12_500_000n}, {status: 'failure', error: new Error('subcall failed')}],
    readContract: async ({address}) => {
      individualReads.push(address);
      return 9_000_000_000_000_000_000n;
    },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.formatted), ['12.5', '9']);
  assert.deepEqual(individualReads, [assets[1].address]);
});

test('an unrecovered token subcall leaves the other balance available and is marked unknown', async () => {
  const {readVaultBalances: read, balanceReadFailed} = readerModule({
    getBalance: async () => 0n,
    multicall: async () => [{status: 'success', result: 12_500_000n}, {status: 'failure', error: new Error('subcall failed')}],
    readContract: async () => { throw new Error('token balance unavailable'); },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.formatted), ['12.5']);
  assert.deepEqual(Array.from(balances.failedTokens, (token) => ({...token})), [{address: assets[1].address, symbol: assets[1].symbol}]);
  assert.equal(balanceReadFailed(balances, 'WETH'), true);
  assert.equal(balanceReadFailed(balances, 'USDC'), false);
  assert.equal(balanceReadFailed(balances, 'ETH'), false);
});

test('a rejected multicall can return known tokens while marking failed individual reads unknown', async () => {
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => { throw new Error('multicall unavailable'); },
    readContract: async ({address}) => {
      if (address === assets[1].address) throw new Error('token balance unavailable');
      return 12_500_000n;
    },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.formatted), ['12.5']);
  assert.deepEqual(Array.from(balances.failedTokens, (token) => ({...token})), [{address: assets[1].address, symbol: assets[1].symbol}]);
});

test('an all-zero multicall keeps its zero when the individual re-read of that token fails', async () => {
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => assets.map(() => ({status: 'success', result: 0n})),
    readContract: async ({address}) => {
      if (address === assets[1].address) throw new Error('token balance unavailable');
      return 0n;
    },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.raw), [0n, 0n]);
  assert.deepEqual(Array.from(balances.failedTokens), []);
});

test('an empty wallet whose every individual re-read is rate-limited still reads as empty', async () => {
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => assets.map(() => ({status: 'success', result: 0n})),
    readContract: async () => { throw new Error('429 Too Many Requests'); },
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.raw), [0n, 0n]);
  assert.deepEqual(Array.from(balances.failedTokens), []);
});

test('an all-zero multicall still takes a non-zero individual read over its zero', async () => {
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => assets.map(() => ({status: 'success', result: 0n})),
    readContract: async ({address}) => (address === assets[0].address ? 12_500_000n : 0n),
  });
  const balances = await read(vault, 'mainnet');
  assert.deepEqual(Array.from(balances.tokens, (token) => token.formatted), ['12.5', '0']);
});

test('a legitimately empty wallet still reports zero balances', async () => {
  const read = reader({
    getBalance: async () => 0n,
    multicall: async () => assets.map(() => ({status: 'success', result: 0n})),
    readContract: async () => 0n,
  });
  const balances = await read(vault, 'mainnet');
  assert.equal(balances.native.raw, 0n);
  assert.deepEqual(Array.from(balances.tokens, (token) => token.raw), [0n, 0n]);
  assert.deepEqual(Array.from(balances.failedTokens), []);
});
