import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const js = ts.transpileModule(readFileSync(new URL('../src/core/drawer-rest.ts', import.meta.url), 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const m = {};
runInNewContext(js, {exports: m});
const {staysOut} = m;

test('Pulled out a third of the way the drawer stays; less, it goes back', () => {
  assert.equal(staysOut(true, 111, 0, 330), true);
  assert.equal(staysOut(true, 109, 0, 330), false);
});

test('Pushed back a third of the way it goes; less, it stays', () => {
  assert.equal(staysOut(false, -111, 0, 330), false);
  assert.equal(staysOut(false, -109, 0, 330), true);
});

test('A flick decides, however short', () => {
  assert.equal(staysOut(true, 20, 800, 330), true);
  assert.equal(staysOut(true, 300, -800, 330), false);
  assert.equal(staysOut(false, -20, -800, 330), false);
  assert.equal(staysOut(false, -200, 800, 330), true);
});
