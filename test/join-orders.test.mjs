import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/join-orders.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

test('accounts are asked a few at a time, and answered in their own order', async () => {
  let now = 0;
  let most = 0;
  const got = await mod.inTurns([5, 1, 3, 2], 2, async (n) => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, n));
    now--;
    return n * 10;
  });
  assert.equal([...got].join(), '50,10,30,20');
  assert.equal(most, 2);
  assert.equal((await mod.inTurns([], 2, async () => 1)).length, 0);
});

test('an order says whose it is', () => {
  const got = mod.tagged([{wallet: 0, list: [{uid: 'a'}]}, {wallet: 7, list: [{uid: 'b'}, {uid: 'c'}]}]);
  assert.equal(got.map((o) => `${o.uid}${o.wallet}`).join(), 'a0,b7,c7');
});
