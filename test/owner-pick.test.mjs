import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/vault/owner-pick.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

test('the key the wallet was added with signs where it is an owner', () => {
  assert.equal(mod.pickOwner(['0xAa', '0xBb'], '0xbB'), '0xBb');
});

test('where it is not one, another owner on this phone does', () => {
  assert.equal(mod.pickOwner(['0xAa'], '0xCc'), '0xAa');
  assert.equal(mod.pickOwner(['0xAa']), '0xAa');
});

test('a request one key here has signed goes to the other, then to none', () => {
  assert.equal(mod.pickOwner(['0xAa', '0xBb'], '0xAa', ['0xaa']), '0xBb');
  assert.equal(mod.pickOwner(['0xAa', '0xBb'], '0xAa', ['0xaa', '0xbb']), null);
});

test('no owner here, no key', () => assert.equal(mod.pickOwner([], '0xCc'), null));
