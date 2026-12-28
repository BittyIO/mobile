import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/guard-lines.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const g = (network, shield, delay = BigInt(shield)) => ({network, shield, level: shield, delay});
const of = (...on) => {
  const {same, lines} = mod.guardLines(on);
  return {same: same && same.level, lines: [...lines].map((l) => `${l.level}:${[...l.networks].join('+')}`)};
};

test('one level on every network is said once', () => {
  assert.deepEqual(of(g('mainnet', 2), g('base', 2)), {same: 2, lines: []});
  assert.deepEqual(of(), {same: null, lines: []});
});

test('levels apart: a line each, the weakest first', () => {
  assert.deepEqual(of(g('mainnet', 3), g('base', 0), g('bsc', 3)), {same: null, lines: ['0:base', '3:mainnet+bsc']});
});

test('two custom ones with their own delays are not said to be alike', () => {
  const custom = (n, d) => ({network: n, shield: 1, level: 'custom', delay: d});
  assert.deepEqual(of(custom('mainnet', 1n), custom('base', 2n)), {same: null, lines: ['custom:mainnet+base']});
});
