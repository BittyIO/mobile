import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

/** wallet/rotation with a store in memory and keys named by where they are, instead of derived. */
function load(next = 0) {
  const state = {keys: {}, next, derived: 0};
  const isKeyOf = (p, index, phrase) => !!p && p.index === index && (p.phrase ?? 'main') === (phrase ?? 'main');
  const mocks = {
    './keyring': {oneTimeKeys: (_root, index) => (k) => (state.derived++, {address: `0x${index}-${k}`})},
    './rotation-store': {
      isKeyOf,
      nextKeyOf: () => state.next,
      rememberKeys: (l) => l.forEach(({address, ...p}) => (state.keys[address] = p)),
      useRotationStore: {getState: () => state},
    },
  };
  const source = readFileSync(new URL('../src/wallet/rotation.ts', import.meta.url), 'utf8');
  const mod = {};
  runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {
    exports: mod,
    require: (id) => mocks[id] ?? {},
    setTimeout,
  });
  return {mod, state};
}
const settle = () => new Promise((r) => setTimeout(r, 150));

test('a phrase just added knows its later keys as far as signing looks, the tenth included', async () => {
  const {mod, state} = load();
  mod.learnKeys({}, [0, 0, 2], 'other');
  await settle();
  assert.equal(Object.keys(state.keys).length, 48);
  assert.deepEqual({...state.keys['0x0-9']}, {index: 0, k: 9, phrase: 'other'});
});

test('keys already known are not derived again', async () => {
  const {mod, state} = load();
  mod.learnKeys({}, [0]);
  await settle();
  const once = state.derived;
  mod.learnKeys({}, [0]);
  await settle();
  assert.equal(state.derived, once);
});
