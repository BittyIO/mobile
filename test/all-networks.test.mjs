import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/all-networks.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const row = (symbol, total, usd) => ({symbol, total, usd});
const plain = (x) => JSON.parse(JSON.stringify(x));

test('the same coin on two networks is two rows, largest first, and both are in the total', () => {
  const j = mod.joinNetworks([
    {network: 'mainnet', stale: false, rows: [row('USDC', 10, 10), row('WETH', 0, 0)]},
    {network: 'base', stale: false, rows: [row('USDC', 25, 25)]},
  ]);
  assert.deepEqual(plain(j.rows.map((r) => [r.network, r.symbol])), [['base', 'USDC'], ['mainnet', 'USDC']]);
  assert.equal(j.total, 35);
  assert.deepEqual(plain(j.missing), []);
});

test('a network that failed is named, its last figures still counted', () => {
  const j = mod.joinNetworks([
    {network: 'mainnet', stale: true, rows: [row('USDC', 10, 10)]},
    {network: 'base', stale: false, rows: [row('USDC', 5, 5)]},
    {network: 'bsc', stale: true, rows: null},
  ]);
  assert.equal(j.total, 15);
  assert.deepEqual(plain(j.missing), ['mainnet', 'bsc']);
});

test('nothing read yet is not a total of zero; an unpriced or unread balance keeps its row', () => {
  assert.equal(mod.joinNetworks([{network: 'base', stale: true, rows: null}]).known, false);
  const j = mod.joinNetworks([{network: 'base', stale: false, rows: [row('XYZ', 3, null), row('ABC', null, null)]}]);
  assert.equal(j.rows.length, 2);
  assert.equal(j.total, 0);
});

const held = (symbol, network, total, usd, o = {}) => ({symbol, network, free: total, yielding: 0, lending: 0, earned: 0, total, usd, legs: [], ...o});

test('the same asset on several networks is one row, added up, with each network behind it', () => {
  const [a, b, ...rest] = plain(
    mod.mergeAssets(
      [held('USDC', 'mainnet', 10, 10, {earned: 1, legs: [{protocol: 'aave'}]}), held('NVDA', 'robinhood', 1, 20), held('USDC', 'base', 25, 25, {viewOnly: true})],
      (r) => r.symbol,
    ),
  );
  assert.deepEqual([a.symbol, a.total, a.usd, a.free, a.earned, a.legs.length, a.viewOnly], ['USDC', 35, 35, 35, 1, 1, false]);
  assert.deepEqual(a.parts.map((p) => p.network), ['base', 'mainnet']);
  assert.deepEqual([b.symbol, b.parts.length, rest.length], ['NVDA', 1, 0]);
});

test('an amount unknown on one network leaves the rest; unknown on all is unknown, not zero', () => {
  const of = (rows) => plain(mod.mergeAssets(rows, (r) => r.symbol))[0];
  assert.equal(of([held('USDC', 'mainnet', null, null), held('USDC', 'base', 5, 5)]).total, 5);
  assert.equal(of([held('USDC', 'mainnet', null, null), held('USDC', 'base', null, null)]).total, null);
});

test('view only is worked out from the keys on the phone now, not from when the rows were saved', () => {
  const saved = [{symbol: 'USDC', owner: '0xa', viewOnly: true}, {symbol: 'UNI', owner: '0xb'}, {symbol: 'DAI'}];
  const flags = (keys) => plain(mod.markViewOnly(saved, (o) => keys.includes(o)).map((r) => !!r.viewOnly));
  assert.deepEqual(flags([]), [true, true, false]);
  assert.deepEqual(flags(['0xa']), [false, true, false]);
  assert.deepEqual(flags(['0xa', '0xb']), [false, false, false]);
});

test('one protocol on several networks is one line; lending and yielding there stay apart', () => {
  const leg = (protocol, kind, amount, earned = 0) => ({protocol, kind, amount, earned});
  const got = mod.mergeLegs(
    [leg('Aave', 'supplied', 10, 1), leg('Sky', 'staked', 2), leg('aave', 'supplied', 5, 2), leg('Morpho', 'supplied', 40), leg('Aave', 'staked', 3)],
    (p) => p.toLowerCase(),
  );
  assert.deepEqual(plain(got.map((l) => [l.protocol, l.kind, l.amount, l.earned])), [
    ['Aave', 'staked', 3, 0],
    ['Sky', 'staked', 2, 0],
    ['Morpho', 'supplied', 40, 0],
    ['Aave', 'supplied', 15, 3],
  ]);
  assert.deepEqual(plain(mod.mergeLegs([], (p) => p)), []);
});

test('Trade opens where the most of the asset is, of what this phone can move', () => {
  const at = (network, usd, o = {}) => ({network, usd, total: usd, ...o});
  const place = (parts, can = () => true, front = 'mainnet') => mod.placeToTrade(parts, can, front)?.network ?? null;
  assert.equal(place([at('mainnet', 1), at('base', 9), at('arbitrum', 3)]), 'base');
  assert.equal(place([at('mainnet', 1), at('base', 9)], (r) => r.network !== 'base'), 'mainnet');
  assert.equal(place([at('mainnet', 1), at('base', 9, {viewOnly: true})]), 'mainnet');
  // Without a price, by how much there is; with none at all, where the app is.
  assert.equal(place([at('mainnet', null, {total: 2}), at('base', null, {total: 5})]), 'base');
  assert.equal(place([at('mainnet', 0), at('base', 0)], undefined, 'base'), 'base');
  assert.equal(place([at('mainnet', 1)], () => false), null);
});

test('of several wallets, Trade opens in the one with the most of it on all its networks', () => {
  const at = (wallet, network, usd, o = {}) => ({wallet, network, usd, total: usd, ...o});
  const place = (parts, can = () => true) => {
    const p = mod.placeToTrade(parts, can, 'mainnet');
    return p && [p.wallet, p.network];
  };
  assert.deepEqual(place([at(1, 'base', 10), at(2, 'base', 6), at(2, 'bsc', 7)]), [2, 'bsc']);
  assert.deepEqual(place([at(1, 'base', 10), at(2, 'base', 6), at(2, 'bsc', 3)]), [1, 'base']);
  // What cannot be moved or traded from here does not count.
  assert.deepEqual(place([at(1, 'base', 10), at(2, 'base', 90, {viewOnly: true})]), [1, 'base']);
  assert.deepEqual(place([at(1, 'base', 10), at(2, 'base', 6), at(2, 'bsc', 7)], (p) => p.network !== 'bsc'), [1, 'base']);
});
