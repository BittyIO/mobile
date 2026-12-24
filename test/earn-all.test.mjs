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
