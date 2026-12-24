import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/served-holdings.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod, BigInt});
const served = (o = {}) => ({at: 1000, balances: {'0xaa': '5', '0xbb': '0'}, failed: [], vault: null, ...o});

test('balances are matched whatever the address case', () => {
  assert.deepEqual([...mod.servedAmounts(served(), ['0xAA', '0xbb'])], [5n, 0n]);
});

test('a token the server could not read, or does not know, is never taken for zero', () => {
  assert.equal(mod.servedAmounts(served({failed: ['0xBB']}), ['0xaa', '0xbb']), null);
  assert.equal(mod.servedAmounts(served(), ['0xaa', '0xcc']), null);
});

test('old figures, or positions still being read, are asked for once more', () => {
  assert.equal(mod.servedAged(served(), 2000), false);
  assert.equal(mod.servedAged(served(), 60_000), true);
  assert.equal(mod.servedAged(served({vault: {positionsStale: true}}), 2000), true);
});
