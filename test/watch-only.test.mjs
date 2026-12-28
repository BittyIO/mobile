import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const load = (path) => {
  const mod = {};
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
  return mod;
};
const {onlyWatched, toChoose} = load('../src/core/watch-rule.ts');
const {dropWatched} = load('../src/core/one-wallet.ts');

test('watched only where somebody else’s key moves it and nothing here does', () => {
  assert.equal(onlyWatched(['not']), true);
  assert.equal(onlyWatched(['not', 'not', 'free']), true);
  assert.equal(onlyWatched(['none']), true);
  assert.equal(onlyWatched(['not', 'mine']), false);
  assert.equal(onlyWatched(['free']), false);
});

test('not said while a network is still unread, nor of none', () => {
  assert.equal(onlyWatched(['not', 'unknown']), false);
  assert.equal(onlyWatched([]), false);
});

test('a watched wallet makes way for the key that moves it, and for nothing else', () => {
  const at = (v) => v.vault ?? v.at ?? null;
  const index = (l) => [...dropWatched(l, at)].map((v) => v.index);
  assert.deepEqual(index([{index: 1, watch: true, vault: '0xEA'}, {index: 2, at: '0xea'}, {index: 3, at: null}]), [2, 3]);
  assert.deepEqual(index([{index: 1, watch: true, vault: '0xEA'}, {index: 2, at: '0xbb'}]), [1, 2]);
});

test('Earn and Trade offer every wallet but those added by address, unless there are no others', () => {
  const index = (l) => [...toChoose(l)].map((w) => w.index);
  assert.deepEqual(index([{index: 1}, {index: 2, watch: false}, {index: 3, watch: true}]), [1, 2]);
  assert.deepEqual(index([{index: 3, watch: true}]), [3]);
  assert.deepEqual(index([]), []);
});
