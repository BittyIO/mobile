import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

function load(path, deps = {}) {
  const src = readFileSync(new URL(path, import.meta.url), 'utf8');
  const exports = {};
  const js = ts.transpileModule(src, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(js, {exports, require: (n) => deps[n] ?? {}});
  return exports;
}
const with_ = (answer) => load('../src/vault/test-coins.ts', {'@/core/chain': {apiUrl: (p) => p, apiFetch: async () => answer}});

test('a server without the route offers nothing, and an error page is a failure', async () => {
  assert.equal((await with_({ok: false}).testCoinsFor('0x1')).on, false);
  const page = {ok: false, json: async () => JSON.parse('<html>')};
  const r = await with_(page).getTestCoins('0x1');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'failed');
});

test('every language has every string', () => {
  const {testcoins} = load('../src/translations/mobile/testcoins.ts');
  const keys = Object.keys(testcoins.en).sort().join();
  assert.equal(Object.keys(testcoins).length, 15);
  for (const [l, table] of Object.entries(testcoins)) assert.equal(Object.keys(table).sort().join(), keys, l);
});
