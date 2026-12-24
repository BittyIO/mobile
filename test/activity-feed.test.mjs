import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/activity-feed.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});
const row = (timestamp, blockNum) => ({timestamp, blockNum});

test('a row with no time stays beside its neighbours instead of sinking to 1970', () => {
  const at = mod.timesOf([row('2026-12-20T00:00:00Z', 9), row(null, 8), row('2026-12-18T00:00:00Z', 7)]);
  assert.deepEqual([...at], [Date.parse('2026-12-20T00:00:00Z'), Date.parse('2026-12-20T00:00:00Z'), Date.parse('2026-12-18T00:00:00Z')]);
  assert.equal(mod.timesOf([row(null, 9), row('2026-12-18T00:00:00Z', 7)])[0], Date.parse('2026-12-18T00:00:00Z'));
});

test('networks are merged by time, whatever their block numbers', () => {
  const out = mod.newestFirst([[{at: 30, n: 'bsc'}, {at: 10, n: 'bsc'}], [{at: 20, n: 'mainnet'}]]);
  assert.deepEqual([...out].map((r) => r.at), [30, 20, 10]);
});
