import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/vault/owner-answer.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

const A = '0xAAaaAaaaAaAaAaaAaAAAAAAAAaaaAaAaAaaAaaAa';
const B = '0xBBbBBBBBbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB';

test('a multisig’s second owner is an owner, on whichever network', () => {
  // The key deleted as "unused": the phone signed with A, and B was the other owner.
  assert.equal(mod.ownerAnswer([[A, B]], B.toLowerCase()), 'owner');
  assert.equal(mod.ownerAnswer([null, [A], [A, B]], B), 'owner');
  assert.equal(mod.ownerAnswer(['failed', [A, B]], B), 'owner');
});

test('"not an owner" is never said on a failed or missing answer', () => {
  assert.equal(mod.ownerAnswer([[A], null], B), 'not');
  assert.equal(mod.ownerAnswer([[A], 'failed'], B), 'unknown');
  assert.equal(mod.ownerAnswer([null, null], B), 'unknown');
  assert.equal(mod.ownerAnswer(['failed'], B), 'unknown');
});
