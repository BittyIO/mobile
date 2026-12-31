import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/core/daily-sum.ts', import.meta.url), 'utf8');
const mod = {};
runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {exports: mod});

const day = (d, earned, balance) => ({day: `2026-12-${d}`, earned, balance});

test('several accounts: a day adds up, one not known stays unknown, newest first', () => {
  const got = mod.sumDays([
    {today: '2026-12-31', days: [day(31, 2n, 100n), day(30, null, 98n), day(29, 1n, 98n)]},
    {today: '2026-12-31', days: [day(31, 3n, 50n), day(30, 1n, 47n)]},
    {today: '2026-12-31', days: []},
  ]);
  assert.equal(got.today, '2026-12-31');
  assert.equal(got.days.map((d) => `${d.day.slice(-2)}:${d.earned}:${d.balance}`).join(' '), '31:5:150 30:null:145 29:1:98');
});
