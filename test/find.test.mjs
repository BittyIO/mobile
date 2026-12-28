import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/find.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const {findWallets, findAssets, withSearch, findPages, findProtocols} = mod;
const names = (l) => [...l].map((x) => x.name);
const A = '0xAbCd11111111111111111111111111111111EF99';
const B = '0x2222222222222222222222222222222222222222';
const wallets = [{name: 'My savings', addresses: [B]}, {name: 'Savings', addresses: [A, B.replace(/2$/, '3')]}];
const assets = [
  {symbol: 'BABA', name: 'Alibaba', on: [{n: 'mainnet', address: A}]},
  {symbol: 'AAVE', name: 'Aave', on: [{n: 'mainnet', address: B}, {n: 'base', address: A}]},
  {symbol: 'COIN', name: 'Coinbase', on: [{n: 'base', address: B}]},
];

test('by name: what starts with it first; nothing typed finds nothing', () => {
  assert.deepEqual(names(findWallets(wallets, ' sav ')), ['Savings', 'My savings']);
  assert.deepEqual(names(findWallets(wallets, ' ')), []);
  assert.deepEqual(names(findAssets(assets, 'a')), ['Aave', 'Alibaba', 'Coinbase']);
  assert.deepEqual(names(findAssets(assets, 'ali')), ['Alibaba']);
});

test('by address: whole or a part, any case, not from the first digits', () => {
  assert.deepEqual(names(findWallets(wallets, A.toLowerCase())), ['Savings']);
  assert.deepEqual(names(findWallets(wallets, '0xabcd')), ['Savings']);
  assert.deepEqual(names(findWallets(wallets, '0xab')), []);
  assert.deepEqual(names(findWallets(wallets, '0x9999999999')), []);
});

test('an asset found by its contract is only where that contract is', () => {
  const got = [...findAssets(assets, A)];
  assert.deepEqual(names(got), ['Alibaba', 'Aave']);
  assert.deepEqual([...got[1].on].map((p) => p.n), ['base']);
});

test('a search is kept once, latest first, ten at most', () => {
  assert.deepEqual([...withSearch(['ETH', 'USDC'], ' usdc ')], ['usdc', 'ETH']);
  assert.deepEqual([...withSearch(['ETH'], '  ')], ['ETH']);
  const many = Array.from({length: 10}, (_, i) => `A${i}`);
  const now = [...withSearch(many, 'B')];
  assert.deepEqual([now.length, now[0], now[9]], [10, 'B', 'A8']);
});

test('a page is found by its name on screen or what people call it', () => {
  const named = {earn: '赚取', trade: 'Handel', bridge: 'Bridge'};
  const pages = (q) => [...findPages(named, q)];
  assert.deepEqual(pages('bridge'), ['bridge']);
  assert.deepEqual(pages(' BRI'), ['bridge']);
  assert.deepEqual(pages('swap'), ['trade']);
  assert.deepEqual(pages('赚'), ['earn']);
  assert.deepEqual(pages('hand'), ['trade']);
  assert.deepEqual(pages('DeFi'), ['earn', 'trade', 'bridge']);
  for (const none of ['', 'b', 'usdc', '0xabcdef']) assert.deepEqual(pages(none), []);
});

test('a protocol is found by the start of its name, with its spaces or without', () => {
  const all = [['Aave V3'], ['Lido', 'Lido V2'], ['Sky', 'Sky V1'], ['Uniswap Universal'], ['CoW Swap', 'CoW Swap V1'], ['Across']].map(([name, shown = name]) => ({name, shown}));
  const found = (q) => [...findProtocols(all, q)].map((p) => p.name);
  assert.deepEqual(found('aave'), ['Aave V3']);
  assert.deepEqual(found('Lido V2'), ['Lido']);
  assert.deepEqual(found('sky'), ['Sky']);
  assert.deepEqual(found('uniswap'), ['Uniswap Universal']);
  assert.deepEqual(found('cowswap'), ['CoW Swap']);
  assert.deepEqual(found('cow swap'), ['CoW Swap']);
  assert.deepEqual(found('across'), ['Across']);
  assert.equal(found('defi').length, 6);
  for (const none of ['a', 'usdc', 'ido']) assert.deepEqual(found(none), []);
});
