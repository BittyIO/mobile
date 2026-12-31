import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/earn-all.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

const lend = (symbol, kind = 'stable') => ({protocol: '0xaave', name: 'Aave V3', kind: 'lending', asset: {symbol, kind}});
const lido = {protocol: '0xlido', name: 'Lido', kind: 'staking', asset: {symbol: 'WETH', kind: 'crypto'}};
const held = (symbol, legs, o = {}) => ({symbol, free: 1, price: 1, stable: true, legs, ...o});
const leg = (protocol, kind, amount, earned = 0) => ({protocol, kind, amount, earned});
const on = (network, routes, holdings, apy = 3, has = true) => ({network, routes, held: holdings, has, apy: () => apy});
const names = (rows) => rows.map((r) => `${r.network}:${r.route.asset.symbol}`).join(' ');

test('money lent on Arbitrum comes before every empty Ethereum market', () => {
  const rows = mod.earnAllRows(
    [
      on('mainnet', [lend('USDC'), lend('USDT')], [held('USDC', []), held('USDT', [])], 9),
      on('arbitrum', [lend('USDC')], [held('USDC', [leg('Aave V3', 'supplied', 50, 2)])]),
    ],
    0.05,
  );
  assert.equal(names(rows), 'arbitrum:USDC mainnet:USDC mainnet:USDT');
  assert.equal(rows[0].amount, 50);
  assert.equal(rows[0].earned, 2);
});

test('positions go by value, empty markets dollars first and then by rate', () => {
  const rows = mod.earnAllRows(
    [
      on('mainnet', [lend('WETH', 'crypto'), lend('USDC')], [held('WETH', [leg('Aave V3', 'supplied', 1)], {price: 3000}), held('USDC', [])], 2),
      on('base', [lend('USDC'), lend('WETH', 'crypto')], [held('USDC', [leg('Aave V3', 'supplied', 100)]), held('WETH', [], {price: 3000})], 8),
      on('arbitrum', [lend('USDC')], [held('USDC', [])], 5),
    ],
    0.05,
  );
  assert.equal(names(rows), 'mainnet:WETH base:USDC arbitrum:USDC mainnet:USDC base:WETH');
});

test('a market paying nothing is hidden unless something is in it; an unknown rate is not nothing', () => {
  const nothing = [on('mainnet', [lend('USDC')], [held('USDC', [])], 0)];
  assert.equal(mod.earnAllRows(nothing, 0.05).length, 0);
  assert.equal(mod.earnAllRows([on('mainnet', [lend('USDC')], [held('USDC', [leg('Aave V3', 'supplied', 5)])], 0)], 0.05).length, 1);
  assert.equal(mod.earnAllRows([on('mainnet', [lend('USDC')], [held('USDC', [])], null)], 0.05).length, 1);
});

test('a stake all on its way out still counts as in use', () => {
  const [r] = mod.earnAllRows([on('mainnet', [lido], [held('WETH', [leg('Lido', 'unstaking', 2)], {price: 3000})], 0)], 0.05);
  assert.equal(r.amount, 0);
  assert.equal(r.queued, 2);
  assert.equal(r.usd, 6000);
});

test("another protocol's position on the same asset is not this one's", () => {
  const sky = {...lido, protocol: '0xsky', name: 'Sky', asset: {symbol: 'USDC', kind: 'stable'}};
  const holdings = [held('USDC', [leg('Sky', 'staked', 7), leg('Aave V3', 'supplied', 4)])];
  assert.equal(mod.earnAllRows([on('base', [sky], holdings)], 0.05)[0].amount, 7);
  assert.equal(mod.earnAllRows([on('base', [lend('USDC')], holdings)], 0.05)[0].amount, 4);
});

test('not read yet is unknown; no wallet there is nothing held', () => {
  assert.equal(mod.earnAllRows([on('base', [lend('USDC')], null)], 0.05)[0].amount, null);
  assert.equal(mod.earnAllRows([on('base', [lend('USDC')], null, 3, false)], 0.05)[0].amount, 0);
});

test('the same coin on several networks is one asset, its networks under it, money first', () => {
  const rows = mod.earnAllRows(
    [
      on('mainnet', [lend('USDC'), lend('USDT')], [held('USDC', [leg('Aave V3', 'supplied', 10, 1)]), held('USDT', [leg('Aave V3', 'supplied', 40)])], 2),
      on('arbitrum', [lend('USDC')], [held('USDC', [leg('Aave V3', 'supplied', 35, 2)])]),
      on('base', [lend('USDC'), lend('WETH', 'crypto')], [held('USDC', []), held('WETH', [])], 9),
    ],
    0.05,
  );
  const assets = mod.earnAssets(rows, (s) => s);
  assert.equal(assets.map((a) => a.id).join(' '), 'USDC:aave v3 USDT:aave v3 WETH:aave v3');
  assert.equal(assets[0].rows.map((r) => r.network).join(' '), 'arbitrum mainnet base');
  assert.equal(assets[0].amount, 45);
  assert.equal(assets[0].earned, 3);
  assert.equal(assets[0].free, 3);
});

test('two protocols on one coin stay apart, and a network not read yet does not blank the sum', () => {
  const sky = {...lido, protocol: '0xsky', name: 'Sky', asset: {symbol: 'USDC', kind: 'stable'}};
  const rows = mod.earnAllRows([on('base', [sky, lend('USDC')], [held('USDC', [leg('Sky', 'staked', 7)])]), on('mainnet', [sky], null)], 0.05);
  const assets = mod.earnAssets(rows, (s) => s);
  assert.equal(assets.length, 2);
  assert.equal(assets[0].amount, 7);
  assert.equal(mod.earnAssets(mod.earnAllRows([on('mainnet', [sky], null)], 0.05), (s) => s)[0].amount, null);
});

test('an asset says the best rate its idle part could be paid where it is, else the one it earns', () => {
  const part = (id, free, o = {}) => ({id, free, total: free, price: 2, stable: false, ...o});
  const rates = {a: [3, 4.24], b: [5], c: [9], d: [null, 0.05], e: []};
  const best = (...parts) => {
    const b = mod.bestRate(parts, (p) => rates[p.id], (_p, r) => r, (p, r) => p.in === r);
    return b && [b.part.id, b.apy];
  };
  assert.deepEqual(best(part('a', 10), part('b', 1)), ['b', 5]);
  assert.deepEqual(best(part('a', 10)), ['a', 4.24]);
  // Not what cannot be moved from here.
  assert.equal(best(part('c', 10, {viewOnly: true})), null);
  // With next to nothing, or nothing: what money put in would be paid.
  assert.deepEqual(best(part('b', 0.004)), ['b', 5]);
  assert.deepEqual(best(part('b', 0), part('a', 0)), ['b', 5]);
  assert.deepEqual(best(part('c', 10, {price: null, stable: true})), ['c', 9]);
  // All of it earning: the rate it is at, not a better one beside it. Some idle: the best for that.
  assert.deepEqual(best(part('a', 0, {total: 10, in: 3})), ['a', 3]);
  assert.deepEqual(best(part('a', 0.1, {total: 10, in: 3}), part('b', 0)), ['a', 3]);
  assert.deepEqual(best(part('a', 5, {total: 10, in: 3})), ['a', 4.24]);
  assert.deepEqual(best(part('a', 0, {total: 0.004, in: 3})), ['a', 4.24]);
  // Cents here and there, some idle and some earning: still said, by what it earns first.
  assert.deepEqual(best(part('b', 0.2), part('a', 0.1, {total: 0.4, in: 3})), ['a', 3]);
  assert.deepEqual(best(part('b', 0.2), part('a', 0.1)), ['b', 5]);
  // Idle where nothing pays, earning elsewhere.
  assert.deepEqual(best(part('e', 10), part('a', 0, {total: 10, in: 3})), ['a', 3]);
  // No market, none read yet, or next to nothing.
  assert.equal(best(part('d', 10), part('e', 10)), null);
  // The same rate twice: where more of it lies.
  const same = mod.bestRate([part('b', 1), part('b', 7)], () => [5], (_p, r) => r, () => false);
  assert.equal(same.part.free, 7);
});

test('several accounts: one row a market, what each has there added up and kept', () => {
  const its = (wallet, network, holdings) => ({...on(network, [lend('USDC')], holdings), wallet});
  const rows = mod.earnAllRows(
    [
      its(1, 'mainnet', [held('USDC', [leg('Aave V3', 'supplied', 2, 1)])]),
      its(2, 'mainnet', [held('USDC', [leg('Aave V3', 'supplied', 5)], {free: 3})]),
      its(1, 'base', null),
      its(2, 'base', [held('USDC', [], {free: 0})]),
    ],
    0.05,
  );
  const got = mod.earnTogether(rows);
  assert.equal(names(got), 'mainnet:USDC base:USDC');
  assert.deepEqual([got[0].amount, got[0].free, got[0].earned, got[0].wallet], [7, 4, 1, undefined]);
  assert.equal(got[0].of.find((r) => r.wallet === 2).amount, 5);
  // One not read leaves the other's.
  assert.equal(got[1].amount, 0);
  assert.equal(mod.earnAssets(got, (s) => s)[0].amount, 7);
});
