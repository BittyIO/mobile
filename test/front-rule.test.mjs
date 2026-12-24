import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/front-rule.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const worth = (o) => Object.entries(o).map(([network, usd]) => ({network, usd}));

test('an empty network gives way to the one holding the most', () => {
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 0, base: 20, arbitrum: 500})), 'arbitrum');
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 0.02, arbitrum: 500})), 'arbitrum');
  assert.equal(mod.betterFront('mainnet', worth({arbitrum: 5})), 'arbitrum');
});

test('a network with money in it stays, though another has more', () => {
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 3, arbitrum: 500})), null);
});

test('nothing anywhere changes nothing; dust only moves off a network with none', () => {
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 0, arbitrum: 0})), null);
  assert.equal(mod.betterFront('mainnet', []), null);
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 0.1, arbitrum: 0.5})), null);
  assert.equal(mod.betterFront('mainnet', worth({mainnet: 0, arbitrum: 0.5})), 'arbitrum');
});
