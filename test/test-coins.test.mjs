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
  assert.equal((await with_({ok: false}).testCoinsFor('sepolia', '0x1')).on, false);
  const page = {ok: false, json: async () => JSON.parse('<html>')};
  const r = await with_(page).getTestCoins('sepolia', '0x1');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'failed');
});

test('every language has every string', () => {
  const {testcoins} = load('../src/translations/mobile/testcoins.ts');
  const keys = Object.keys(testcoins.en).sort().join();
  assert.equal(Object.keys(testcoins).length, 15);
  for (const [l, table] of Object.entries(testcoins)) assert.equal(Object.keys(table).sort().join(), keys, l);
});

test('a wallet not activated yet is asked for with its owner, on the network in front', async () => {
  const asked = [];
  const {testCoinsFor, getTestCoins, hasTestCoins} = load('../src/vault/test-coins.ts', {
    '@/core/chain': {apiUrl: (p, n) => `${n}:${p}`, apiFetch: async (u, o) => (asked.push([u, o?.body]), {ok: true, json: async () => ({ok: true})})},
  });
  await testCoinsFor('base-sepolia', '0x1', '0x2');
  await getTestCoins('base-sepolia', '0x1', '0x2');
  assert.match(asked[0][0], /^base-sepolia:.*vault=0x1&owner=0x2$/);
  assert.equal(asked[1][1], '{"vault":"0x1","owner":"0x2"}');
  assert.equal(hasTestCoins('mainnet'), false);
});

test('offered on each testnet until the wallet has had some there, then never again', () => {
  const flags = new Map();
  const {wantsTestCoins, rememberTestCoins} = load('../src/vault/test-coins.ts', {
    '@/core/chain': {},
    '@/core/prefs': {getFlag: (k) => flags.get(k) ?? false, setFlag: (k, v) => flags.set(k, v)},
  });
  const at = (network, holds) => ({network, vault: '0xAb', holds});
  const nets = (list) => wantsTestCoins(list).map((a) => a.network).join();
  assert.equal(nets([at('sepolia', false), at('base-sepolia', false), at('mainnet', false)]), 'sepolia,base-sepolia');
  // Held, or not read yet.
  assert.equal(nets([at('sepolia', true), at('base-sepolia', null)]), '');
  // Had on one and spent: only the other is left.
  rememberTestCoins('sepolia', '0xaB');
  assert.equal(nets([at('sepolia', false), at('base-sepolia', false)]), 'base-sepolia');
});

test('an account holds coins only by its own free ones, and is unread until all is', () => {
  const {coinsAt} = load('../src/vault/test-coins.ts', {'@/core/format': {displaySymbol: (x) => x}});
  const rows = [
    {symbol: 'USDC', network: 'sepolia', wallet: 1, free: 5},
    {symbol: 'USDT', network: 'sepolia', wallet: 2, free: 0},
    {symbol: 'USDC', network: 'base-sepolia', wallet: 2},
  ];
  assert.equal(coinsAt(rows, 'sepolia', 1, false), true);
  assert.equal(coinsAt(rows, 'sepolia', 2, true), false);
  assert.equal(coinsAt(rows, 'sepolia', 2, false), null);
  // Its free part not known.
  assert.equal(coinsAt(rows, 'base-sepolia', 2, true), null);
});
