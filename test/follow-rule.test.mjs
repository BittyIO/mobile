import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/follow-rule.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const pick = (...a) => mod.entryFor(...a)?.index;

const first = {index: 1, owner: '0xFirst'};
const received = {index: 2, owner: '0xKey', vault: '0xV'};
const multisig = {index: 3, owner: '0xSafe', safe: '0xSafe', vault: '0xV'};

test('a wallet made a multisig here is the multisig’s, though a key had it before', () => {
  assert.equal(pick([first, received, multisig], 1), 3);
  assert.equal(pick([first, received, multisig], 2, '0xSAFE'), 3);
});

test('the owner on the chain decides over everything the phone assumed', () => {
  assert.equal(pick([first, received, multisig], 3, '0xkey'), 2);
  assert.equal(pick([first, received, multisig], 3, '0xFirst'), 1);
});

test('an owner with no entry leaves the wallet in front alone', () => {
  assert.equal(pick([first, received], 1, '0xOneTime'), 1);
});

test('without the owner: received here, else the one in front', () => {
  assert.equal(pick([first, received], 1), 2);
  assert.equal(pick([first, {index: 9, owner: '0xFirst'}], 9), 9);
  assert.equal(pick([], 1), undefined);
});
