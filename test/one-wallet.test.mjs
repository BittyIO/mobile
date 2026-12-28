import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/one-wallet.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const at = (v) => v.vault ?? v.at ?? null;
const names = (l) => [...mod.oneWallet(l, at)].map((v) => v.name);

test('one address, one name: its creator’s', () => {
  const l = [
    {index: 5, name: 'TestVault', safe: '0xS', vault: '0xEA'},
    {index: 1, name: 'Test', at: '0xea'},
    {index: 2, name: '', vault: '0xEA'},
    {index: 3, name: 'Other', at: '0xbb'},
  ];
  assert.deepEqual(names(l), ['Test', 'Test', 'Test', 'Other']);
});

test('an unnamed creator takes the name another entry was given', () => {
  assert.deepEqual(names([{index: 1, name: '', at: '0xea'}, {index: 5, name: 'TestVault', safe: '0xS', vault: '0xEA'}]), ['TestVault', 'TestVault']);
});

test('entries with no address yet are never taken for one wallet', () => {
  assert.deepEqual(names([{index: 1, name: 'A'}, {index: 2, name: 'B'}, {index: 3, name: ''}]), ['A', 'B', '']);
});

test('pinned on one network, pinned on all; other wallets are not', () => {
  const l = [{index: 1, name: '', at: '0xea'}, {index: 5, name: '', safe: '0xS', vault: '0xEA', pinned: true}, {index: 3, name: '', at: '0xbb'}];
  assert.deepEqual([...mod.oneWallet(l, at)].map((v) => !!v.pinned), [true, true, false]);
});

test('hidden only when every entry was: a wallet never goes missing', () => {
  const l = [{index: 1, name: '', at: '0xea', hidden: true}, {index: 5, name: '', safe: '0xS', vault: '0xEA'}, {index: 3, name: '', at: '0xbb', hidden: true}];
  assert.deepEqual([...mod.oneWallet(l, at)].map((v) => !!v.hidden), [false, false, true]);
});

test('one icon per address: the main entry\'s, else the one another entry was given', () => {
  const icons = (l) => [...mod.oneWallet(l, at)].map((v) => v.icon);
  const safe = {index: 5, name: '', safe: '0xS', vault: '0xEA', icon: 'treasury'};
  assert.deepEqual(icons([{index: 1, name: '', at: '0xea', icon: 'saving'}, safe, {index: 3, name: '', at: '0xbb'}]), ['saving', 'saving', undefined]);
  assert.deepEqual(icons([{index: 1, name: '', at: '0xea'}, safe]), ['treasury', 'treasury']);
});
